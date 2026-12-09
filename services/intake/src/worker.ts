// The intake Worker (PLAN.md §5.9, WP-8.2a, D156): m3a's hosted intake queue on Cloudflare, the one door to its D1
// database (services/intake/migrations), deployed with services/intake/wrangler.jsonc (its entry is ./index.ts).
// Who a request comes from:
// - a contributor key in `x-m3a-key` (what an agent holds): submits, and reads its contributor's own submissions; a
//   key of another shape (KEY_SHAPE), an empty one too, is refused (401 E_KEY) on every route that takes one, a
//   token beside it or not (the root and signing in take none);
// - `authorization: Bearer <token>`: the checker's token (CHECKER_TOKEN, intake.yml's) moves states up to `awaiting
//   review` and reads every submission; the owner's (OWNER_TOKEN) decides and reads every one; a session token from
//   signing in (./signin.ts) is the owner's when its GitHub id is OWNER, else a contributor's, who adds and revokes its
//   keys (the gallery's contributor page): adding one gets a pairing code, which the agent sends with its key to
//   POST /keys/pair, so only who holds a key adds it, and the page never sees it;
// - nothing: anonymous, which gets nothing (but GitHub sign-in's start, which touches no database).
// A list answers a page at a time (`next`, then `?after=`), 100 rows or 512 KiB of JSON at most, sized by each row's
// stored byte count, so no request reads every submission's text.
// The owner is a GitHub numeric id (`github:<id>`), never a login or a name. Routes answer JSON; a refusal is
// `{ error: "E_CODE: message" }`, as packages/tools/src/intake/hosted.ts reads it. Only PAGE_ORIGINS get CORS, and
// nothing uses cookies. Secrets (CHECKER_TOKEN, OWNER_TOKEN, GITHUB_CLIENT_SECRET) are Worker secrets; a token
// under 32 characters counts as unset, so a weak one fails closed.
import { STATES, type ListFilter, type State, type Verdict } from "../../../packages/tools/src/intake/types.ts";
import type { D1Database } from "./d1.ts";
import { KEY_IS, KEY_SHAPE, cappedBody, handle, sha256 } from "./handler.ts";
import { callback, pageOrigins, session, sessionOf, signOut, start, type SigninEnv } from "./signin.ts";
import { Refusal, addPairing, advance, d1SubmitStore, decide, keysOf, list, pairKey, read, revokeKey } from "./store.ts";

/** The Worker's bindings, vars and secrets (wrangler.jsonc; services/intake/README.md sets them). */
export interface Env extends SigninEnv {
  DB: D1Database;
  /** The owner's GitHub account, `github:<numeric id>`. */
  OWNER?: string;
  /** The checker's and the owner's tokens (secrets, 32 characters or more). */
  CHECKER_TOKEN?: string;
  OWNER_TOKEN?: string;
}

/** What the Worker reaches outside its bindings: fetch (GitHub's, at sign-in) and the clock. */
export interface Deps {
  fetch: typeof fetch;
  now(): Date;
}

/** Who a request comes from. */
type Who = { role: "anon" } | { role: "contributor"; id: string; login: string | null } | { role: "checker" } | { role: "owner"; id: string };

const OWNER_ID = /^github:\d+$/, HASH = /^[0-9a-f]{64}$/, BODY_MAX = 262_144;
/** The most bytes a move's or a decision's body takes (its report, its note). */
const MOVE_MAX = BODY_MAX;

const own = (env: Env): string | null => (env.OWNER && OWNER_ID.test(env.OWNER) ? env.OWNER : null);
const strong = (t: string | undefined): t is string => typeof t === "string" && t.length >= 32;

/** Who `req` comes from (a key, a token, or nothing). */
async function whoIs(req: Request, env: Env, now: number): Promise<Who> {
  const key = req.headers.get("x-m3a-key"), auth = req.headers.get("authorization");
  const bearer = auth && /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
  // a key sent is a key, an empty one too: one of another shape is refused as such, with a token or without
  if (key !== null && !KEY_SHAPE.test(key)) throw new Refusal(401, "E_KEY", `a contributor key is ${KEY_IS}; make one with openssl rand -hex 32 and add it on the gallery's contributor page`);
  if (key !== null && auth) throw new Refusal(400, "E_INPUT", "send a contributor key or a token, not both");
  if (key !== null) {
    const uid = await d1SubmitStore(env.DB, () => new Date(now)).contributor(await sha256(key));
    if (!uid) throw new Refusal(401, "E_KEY", "no such contributor key, or it was revoked; get a new one on the gallery's contributor page");
    return { role: "contributor", id: uid, login: null };
  }
  if (auth && !bearer) throw new Refusal(401, "E_ROLE", "authorization is `Bearer <token>`");
  if (!bearer) return { role: "anon" };
  const h = await sha256(bearer), owner = own(env);
  if (strong(env.CHECKER_TOKEN) && h === (await sha256(env.CHECKER_TOKEN))) return { role: "checker" };
  if (strong(env.OWNER_TOKEN) && owner && h === (await sha256(env.OWNER_TOKEN))) return { role: "owner", id: owner };
  const s = await sessionOf(env, bearer, now);
  if (!s) throw new Refusal(401, "E_ROLE", "that token is unknown or expired; sign in again on the gallery's contributor page");
  return owner && s.uid === owner ? { role: "owner", id: owner } : { role: "contributor", id: s.uid, login: s.login };
}

const ANON = "anonymous gets nothing from the intake store; sign in (a contributor key, the checker's token or the owner's)";
/** Refuses unless `who` is one of `roles`. */
function only<R extends Who["role"]>(who: Who, roles: R[], what: string): asserts who is Extract<Who, { role: R }> {
  if ((roles as string[]).includes(who.role)) return;
  if (who.role === "anon") throw new Refusal(401, "E_ROLE", ANON);
  throw new Refusal(403, "E_ROLE", `only ${roles.map((r) => (r === "owner" ? "the owner" : r === "checker" ? "the checker" : "a contributor")).join(" or ")} ${what}; this request comes from the ${who.role}`);
}

/** A request's JSON body, at most `cap` bytes. */
async function body<T>(req: Request, cap: number): Promise<T> {
  const raw = await cappedBody(req, cap);
  if (raw === null) throw new Refusal(413, "E_SIZE", `the request is over ${cap} bytes`);
  try {
    const v = JSON.parse(raw) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as T;
  } catch {
    // answered below
  }
  throw new Refusal(400, "E_INPUT", "the body is a JSON object");
}

const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

/** Answers one request (a refusal as its status; anything else as 500 E_STORE, naming no secret). */
export async function serve(req: Request, env: Env, deps: Deps = { fetch: (i, init) => fetch(i, init), now: () => new Date() }): Promise<Response> {
  const origin = req.headers.get("origin"), cors = origin && pageOrigins(env).includes(origin) ? origin : null;
  let res: Response;
  if (req.method === "OPTIONS") res = new Response(null, { status: cors ? 204 : 403, headers: cors ? { "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "600" } : {} });
  else {
    try {
      res = await route(req, env, deps);
    } catch (err) {
      // a refusal as itself; a schema trigger's (E_STATE, E_INPUT) or the rate's as a conflict; anything else as E_STORE
      const said = /\b(E_STATE|E_INPUT|E_RATE): (.*?)(?:: SQLITE_\w+.*)?$/m.exec(err instanceof Refusal ? "" : String((err as Error)?.message ?? err));
      res = err instanceof Refusal ? json(err.status, { error: `${err.code}: ${err.message}` }) : said ? json(said[1] === "E_RATE" ? 429 : 409, { error: `${said[1]}: ${said[2]}` }) : json(500, { error: "E_STORE: the store failed; send it again later" });
    }
  }
  const out = new Response(res.body, res);
  out.headers.set("cache-control", "no-store");
  out.headers.set("x-content-type-options", "nosniff");
  if (cors) {
    out.headers.set("access-control-allow-origin", cors);
    out.headers.append("vary", "origin");
  }
  return out;
}

async function route(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.replace(/\/+$/, "") || "/", m = req.method, now = deps.now().getTime();
  const at = (re: RegExp) => re.exec(path);
  if (m === "GET" && path === "/") return json(200, { service: "m3a intake", docs: "https://github.com/michaelcrosato/my-3danimations/blob/main/CONTRIBUTING.md" });
  // signing in (the contributor page)
  if (m === "GET" && path === "/auth/github") return start(req, env, now);
  if (m === "GET" && path === "/auth/github/callback") return callback(req, env, deps.fetch, now);
  if (m === "POST" && path === "/auth/session") return json(200, await session(await body(req, 4096), env, now));
  // submitting: the handler, then the submission whole
  if (m === "POST" && path === "/submit") {
    const res = await handle(req, { store: d1SubmitStore(env.DB, deps.now), now: deps.now });
    if (res.status !== 200 && res.status !== 201) return res;
    const { submission } = (await res.json()) as { submission: { id: string } };
    return json(res.status, { submission: await read(env.DB, submission.id) });
  }
  // an agent adds its key with the pairing code its human was shown (the key alone; it isn't anyone's yet)
  if (m === "POST" && path === "/keys/pair") {
    const key = req.headers.get("x-m3a-key");
    if (key === null || !KEY_SHAPE.test(key)) throw new Refusal(401, "E_KEY", `send the agent's contributor key in x-m3a-key, ${KEY_IS} (openssl rand -hex 32)`);
    if (req.headers.get("authorization")) throw new Refusal(400, "E_INPUT", "pair with the contributor key alone (x-m3a-key), no token");
    const b = await body<{ code?: unknown }>(req, 4096);
    return json(201, { key: await pairKey(env.DB, key, b.code, now) });
  }
  const who = await whoIs(req, env, now);
  if (m === "POST" && path === "/auth/signout") {
    only(who, ["contributor", "owner"], "signs out");
    const t = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    if (t) await signOut(env, t);
    return json(200, { signedOut: true });
  }
  if (m === "GET" && path === "/me") {
    only(who, ["contributor", "owner"], "has an account");
    const s = await sessionOf(env, /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "", now);
    return json(200, { id: who.id, login: s?.login ?? (who.role === "contributor" ? who.login : null), owner: who.role === "owner" });
  }
  // keys: a signed-in human's own (a key alone can't add another key): a pairing code for its agent, the list, revoking
  if (path === "/keys" || path.startsWith("/keys/")) {
    const s = await sessionOf(env, /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "", now);
    if (!s) throw new Refusal(401, "E_ROLE", "keys are added and revoked signed in, on the gallery's contributor page");
    if (m === "GET" && path === "/keys") return json(200, { keys: await keysOf(env.DB, s.uid) });
    if (m === "POST" && path === "/keys") {
      const b = await body<{ label?: unknown }>(req, 4096);
      const p = await addPairing(env.DB, s.uid, typeof b.label === "string" ? b.label.trim() : b.label, now);
      return json(201, { ...p, pair: `${url.origin}/keys/pair` });
    }
    const revoke = at(/^\/keys\/([^/]+)\/revoke$/);
    if (m === "POST" && revoke && HASH.test(revoke[1]!)) {
      await revokeKey(env.DB, s.uid, revoke[1]!, now);
      return json(200, { keys: await keysOf(env.DB, s.uid) });
    }
  }
  // the queue
  if (m === "GET" && path === "/owner") {
    only(who, ["checker", "owner"], "reads who the owner is");
    const o = own(env);
    if (!o) throw new Refusal(503, "E_STORE", "the Worker names no owner (its OWNER var, github:<numeric id>)");
    return json(200, { owner: o });
  }
  if (m === "GET" && path === "/submissions") {
    only(who, ["contributor", "checker", "owner"], "reads submissions");
    const q = url.searchParams, f: ListFilter = {};
    if (q.has("state")) f.state = q.get("state") as State;
    if (q.has("contributor")) f.contributor = q.get("contributor")!;
    if (q.has("motion")) f.motion = q.get("motion")!;
    return json(200, await list(env.DB, f, who.role === "contributor" ? who.id : null, q.get("after")));
  }
  const one = at(/^\/submissions\/([^/]+)$/), move = at(/^\/submissions\/([^/]+)\/(advance|decide)$/);
  if (m === "GET" && one) {
    only(who, ["contributor", "checker", "owner"], "reads submissions");
    const s = await read(env.DB, one[1]!);
    if (!s || (who.role === "contributor" && s.contributor !== who.id)) throw new Refusal(404, "E_NO_SUBMISSION", `no submission ${JSON.stringify(one[1]!.slice(0, 40))} this role may read`);
    return json(200, { submission: s });
  }
  if (m === "POST" && move?.[2] === "advance") {
    only(who, ["checker"], "moves a submission's state");
    const b = await body<{ to?: unknown; reason?: string | null; report?: unknown; motion?: string | null }>(req, MOVE_MAX);
    if (typeof b.to !== "string" || !STATES.includes(b.to as State)) throw new Refusal(400, "E_INPUT", `to is one of ${STATES.join(", ")}`);
    return json(200, { submission: await advance(env.DB, move[1]!, b.to as State, b, now) });
  }
  if (m === "POST" && move?.[2] === "decide") {
    only(who, ["owner"], "decides");
    const b = await body<{ as?: unknown; hash?: unknown; note?: unknown; date?: unknown }>(req, MOVE_MAX);
    return json(200, await decide(env.DB, move[1]!, { as: b.as as Verdict, hash: String(b.hash ?? ""), note: (b.note ?? "") as string, date: String(b.date ?? "") }, who.id, now));
  }
  throw new Refusal(404, "E_INPUT", `no route ${m} ${path.slice(0, 80)}; the routes are in services/intake/src/worker.ts`);
}
