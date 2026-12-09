// Signing in to the intake Worker with GitHub (PLAN.md §5.9, D156): how a contributor's human gets a session on the
// gallery's contributor page, to add and revoke the keys its agent submits with. No cookie: the page makes a verifier,
// keeps it in its own sessionStorage and sends only its SHA-256 (the challenge) with the sign-in; GitHub sends the
// browser back to the Worker, which names the account (its numeric id, which never changes, and its login) and sends
// the browser on to the page with a one-time grant in the link's fragment; the page trades the grant and its verifier
// for a session token it keeps in memory (an hour). So a grant that leaks is worth nothing without the browser that
// started the sign-in, the page is only ever one of PAGE_ORIGINS, and no token is ever in a link. Starting a sign-in
// reads and writes nothing: its state carries the challenge, the page and its expiry, signed with an HMAC under the
// GitHub app's secret, so no one can fill a table or spend the database's reads by starting sign-ins; a row is written
// only once GitHub has named an account, keyed by the state, so a state is used once. Every secret is stored as its
// SHA-256. GitHub's token is used once, to read who signed in, and dropped. What went wrong goes back to the page as
// a fixed code (`declined`, `github`, `expired`, `used`), never as text a link could carry. Signing out ends the
// session and the account's pairing codes still open.
import type { D1Database } from "./d1.ts";
import { sha256 } from "./handler.ts";
import { Refusal } from "./store.ts";

/** How long a sign-in may take, and how long a session lasts (ms). */
export const SIGNIN_MS = 600_000, SESSION_MS = 3_600_000;
/** The longest page address a sign-in carries back (its origin and path). */
const PAGE_MAX = 200;

/** What signing in reads from the Worker's environment. */
export interface SigninEnv {
  DB: D1Database;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** The pages that may sign in here, comma-separated origins (https://example.org). */
  PAGE_ORIGINS?: string;
  /** GitHub's site and API (the real ones by default; tests give stand-ins). */
  GITHUB_WEB?: string;
  GITHUB_API?: string;
}

/** A session: whose it is. */
export interface Session {
  uid: string;
  login: string;
}

const B64URL43 = /^[A-Za-z0-9_-]{43}$/;

/** `bytes` as base64url, unpadded. */
export const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** 32 random bytes as base64url (43 characters): a state, a grant or a token. */
export const secret = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));
/** The PKCE challenge of a verifier: the base64url SHA-256 of its text. */
export const challengeOf = async (verifier: string): Promise<string> => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

/** The page origins sign-in sends back to. */
export const pageOrigins = (env: SigninEnv): string[] => (env.PAGE_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);

/** Where a sign-in sends the browser back to, when it is one of PAGE_ORIGINS' pages (else null): its origin and path,
 *  never its query or fragment. */
function pageOf(env: SigninEnv, raw: string | null): string | null {
  let u: URL;
  try {
    u = new URL(raw ?? "");
  } catch {
    return null;
  }
  const page = `${u.origin}${u.pathname}`;
  return pageOrigins(env).includes(u.origin) && page.length <= PAGE_MAX ? page : null;
}

const text = new TextEncoder();
/** The HMAC key a sign-in's state is signed with: derived from the GitHub app's client secret, for this use alone. */
const stateKey = (env: SigninEnv) => crypto.subtle.importKey("raw", text.encode(`m3a-intake sign-in state\n${env.GITHUB_CLIENT_SECRET ?? ""}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const unbase64url = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** What a sign-in's state carries: the page's challenge, the page, when it expires (ms) and a nonce. */
interface State {
  c: string;
  r: string;
  e: number;
  n: string;
}

/** A signed state: base64url JSON, a dot, and its HMAC-SHA256. */
async function signState(env: SigninEnv, st: State): Promise<string> {
  const body = base64url(text.encode(JSON.stringify(st)));
  return `${body}.${base64url(new Uint8Array(await crypto.subtle.sign("HMAC", await stateKey(env), text.encode(body))))}`;
}

/** The state `raw` carries when its HMAC checks and its page is still one of PAGE_ORIGINS, and whether it has expired
 *  at `now`; else null. */
async function stateOf(env: SigninEnv, raw: string, now: number): Promise<{ st: State; expired: boolean } | null> {
  const m = /^([A-Za-z0-9_-]{1,600})\.([A-Za-z0-9_-]{43})$/.exec(raw);
  if (!m) return null;
  try {
    // one spelling a state: base64url leaves spare bits in its last character, which no altered copy may use (and a
    // body of 4k+1 characters is no base64 at all: atob throws on it, which lands below as any bad state)
    if (base64url(unbase64url(m[1]!)) !== m[1] || base64url(unbase64url(m[2]!)) !== m[2]) return null;
    if (!(await crypto.subtle.verify("HMAC", await stateKey(env), unbase64url(m[2]!), text.encode(m[1]!)))) return null;
    const st = JSON.parse(new TextDecoder().decode(unbase64url(m[1]!))) as Partial<State>;
    if (typeof st.c !== "string" || !B64URL43.test(st.c) || typeof st.e !== "number" || st.e > now + SIGNIN_MS || typeof st.r !== "string") return null;
    return pageOf(env, st.r) === st.r ? { st: st as State, expired: st.e < now } : null;
  } catch {
    return null;
  }
}

const web = (env: SigninEnv) => (env.GITHUB_WEB ?? "https://github.com").replace(/\/+$/, ""), api = (env: SigninEnv) => (env.GITHUB_API ?? "https://api.github.com").replace(/\/+$/, "");
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

const unset = () => new Refusal(503, "E_STORE", "signing in isn't set up here yet (the Worker's GitHub app, services/intake/README.md)");

/** GET /auth/github?redirect_to=<page>&challenge=<S256 of the page's verifier>: starts a sign-in, sending the browser to
 *  GitHub with a signed state. It touches no database. */
export async function start(req: Request, env: SigninEnv, now: number): Promise<Response> {
  const q = new URL(req.url).searchParams, page = pageOf(env, q.get("redirect_to")), challenge = q.get("challenge") ?? "";
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) throw unset();
  if (!page) throw new Refusal(400, "E_INPUT", "redirect_to is the contributor page this Worker serves (one of its PAGE_ORIGINS)");
  if (!B64URL43.test(challenge)) throw new Refusal(400, "E_INPUT", "challenge is the base64url SHA-256 of the page's verifier (43 characters)");
  const state = await signState(env, { c: challenge, r: page, e: now + SIGNIN_MS, n: base64url(crypto.getRandomValues(new Uint8Array(16))) });
  const back = `${new URL(req.url).origin}/auth/github/callback`;
  return redirect(`${web(env)}/login/oauth/authorize?${new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: back, state, allow_signup: "true" })}`);
}

/** GET /auth/github/callback?code&state: GitHub's answer. Names the account, then sends the browser back to the page
 *  with a one-time grant (or with what went wrong). A state this Worker didn't sign answers 400; one it signed goes
 *  back to its page, so a sign-in that took GitHub over ten minutes, or a Back to a used one, lands there. */
export async function callback(req: Request, env: SigninEnv, f: typeof fetch, now: number): Promise<Response> {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) throw unset();
  const q = new URL(req.url).searchParams, state = q.get("state") ?? "", signed = await stateOf(env, state, now);
  if (!signed) throw new Refusal(400, "E_KEY", "this sign-in expired or isn't one this Worker started; start again from the contributor page");
  const { st } = signed, hash = await sha256(state);
  // a fixed code, never GitHub's words: the page says what each means
  const fail = (why: "declined" | "github" | "expired" | "used") => redirect(`${st.r}#${new URLSearchParams({ error: why })}`);
  if (signed.expired) return fail("expired");
  if (await env.DB.prepare("select 1 as x from signins where state = ?1").bind(hash).first()) return fail("used");
  if (q.get("error")) return fail(q.get("error") === "access_denied" ? "declined" : "github");
  const code = q.get("code");
  if (!code) return fail("github");
  const back = `${new URL(req.url).origin}/auth/github/callback`;
  const tok = await f(`${web(env)}/login/oauth/access_token`, { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: back }) })
    .then((r) => r.json() as Promise<{ access_token?: string }>)
    .catch(() => ({}) as { access_token?: string });
  if (!tok.access_token) return fail("github");
  type GitHubUser = { id?: unknown; login?: unknown };
  const user: GitHubUser = await f(`${api(env)}/user`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/vnd.github+json", "user-agent": "m3a-intake" } })
    .then((r) => (r.ok ? (r.json() as Promise<GitHubUser>) : {}))
    .catch(() => ({}));
  if (typeof user.id !== "number" || !Number.isSafeInteger(user.id) || typeof user.login !== "string") return fail("github");
  const uid = `github:${user.id}`, login = user.login.slice(0, 64), grant = secret();
  // the state's row is its one use: a second callback with it inserts nothing (and names no one)
  const [, , named] = await env.DB.batch([
    env.DB.prepare("delete from signins where created_at < ?1").bind(now - SIGNIN_MS),
    env.DB.prepare("insert into contributors (id, login, seen_at) values (?1, ?2, ?3) on conflict (id) do update set login = excluded.login, seen_at = excluded.seen_at").bind(uid, login, now),
    env.DB.prepare("insert into signins (state, challenge, redirect, created_at, uid, login, grant_hash) values (?1, ?2, ?3, ?4, ?5, ?6, ?7) on conflict (state) do nothing")
      .bind(hash, st.c, st.r, now, uid, login, await sha256(grant)),
  ]);
  if (!named!.meta.changes) return fail("used"); // another callback with this state got here first
  return redirect(`${st.r}#${new URLSearchParams({ grant })}`);
}

/** POST /auth/session `{ grant, verifier }`: the page's grant and the verifier its challenge was made from, traded once
 *  for a session token (an hour). */
export async function session(body: { grant?: unknown; verifier?: unknown }, env: SigninEnv, now: number): Promise<{ token: string; user: { id: string; login: string }; expires: string }> {
  const { grant, verifier } = body;
  if (typeof grant !== "string" || typeof verifier !== "string" || verifier.length < 43 || verifier.length > 128) throw new Refusal(400, "E_INPUT", "send { grant, verifier }: the grant the sign-in sent back and the page's verifier");
  const h = await sha256(grant), row = await env.DB.prepare("select state, challenge, uid, login, created_at from signins where grant_hash = ?1").bind(h).first<{ state: string; challenge: string; uid: string; login: string; created_at: number }>();
  if (!row) throw new Refusal(401, "E_KEY", "this sign-in expired or was used already; sign in again");
  // one try, right or wrong; the row stays (spent) for its ten minutes, so a callback with its state is refused
  const used = await env.DB.prepare("update signins set spent = 1 where state = ?1 and spent = 0").bind(row.state).run();
  if (!used.meta.changes || row.created_at < now - SIGNIN_MS || (await challengeOf(verifier)) !== row.challenge) throw new Refusal(401, "E_KEY", "this sign-in expired or was started in another browser; sign in again");
  const token = secret(), expires = now + SESSION_MS;
  await env.DB.batch([
    env.DB.prepare("delete from sessions where expires_at < ?1").bind(now),
    env.DB.prepare("insert into sessions (token, uid, login, created_at, expires_at) values (?1, ?2, ?3, ?4, ?5)").bind(await sha256(token), row.uid, row.login, now, expires),
  ]);
  return { token, user: { id: row.uid, login: row.login }, expires: new Date(expires).toISOString() };
}

/** The live session a bearer token names, or null. */
export async function sessionOf(env: SigninEnv, token: string, now: number): Promise<Session | null> {
  return env.DB.prepare("select uid, login from sessions where token = ?1 and expires_at > ?2").bind(await sha256(token), now).first<Session>();
}

/** Ends the session a bearer token names, and its account's pairing codes still open (a code shown before signing out
 *  adds no key after). */
export async function signOut(env: SigninEnv, token: string): Promise<void> {
  const h = await sha256(token);
  await env.DB.batch([
    env.DB.prepare("delete from pairings where uid = (select uid from sessions where token = ?1)").bind(h),
    env.DB.prepare("delete from sessions where token = ?1").bind(h),
  ]);
}
