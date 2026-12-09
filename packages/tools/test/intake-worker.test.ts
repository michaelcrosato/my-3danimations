// The intake Worker (services/intake/src/worker.ts, D156) on a stand-in for D1 over node:sqlite (./intake-d1.ts), its
// migrations applied: what the contract suite doesn't reach. Anonymous gets nothing anywhere; signing in with GitHub
// (a stand-in for GitHub's two calls) runs from the page's challenge to a session, refusing a grant without its
// verifier, a page that isn't one of PAGE_ORIGINS and an expired sign-in; a signed-in contributor adds, lists and
// revokes its own keys, stored hashed, at most 20 a day, and a revoked key submits nothing; a used pairing code names
// the key it added; the owner is a GitHub id, never a login; the day's limit holds against requests that race past the
// count; the database itself refuses what no request may do; a page of the list is one range of the index its
// filters name in id order, statistics or none, its JSON within 512 KiB, and a walk of the pages lists every row in
// the filter all through it; CORS answers only the pages; a weak token counts as none; wrangler.jsonc reads as
// wrangler reads it.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SQLInputValue } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { sha256 } from "../../../services/intake/src/handler.ts";
import { challengeOf, SIGNIN_MS } from "../../../services/intake/src/signin.ts";
import { d1SubmitStore, list, PAGE_BYTES, PAGE_ROWS } from "../../../services/intake/src/store.ts";
import { serve, type Env } from "../../../services/intake/src/worker.ts";
import { hostedStore, type State } from "../src/intake/index.ts";
import { CHECKER, OWNER, readJsonc, replaceOutsideComments, seedKey, testEnv, TEST_OWNER, workerFetch } from "./intake-d1.ts";

const ROOT = join(import.meta.dirname, "../../..");

const T0 = Date.parse("2026-10-19T12:00:00Z"), PAGE = "http://localhost:4177/src/contributors/", BASE = "https://intake.test";
const VERIFIER = "v".repeat(20) + "0123456789abcdefghijklmnopqrstuvw"; // 53 characters, as a page makes one
const TEXT = (n: number | string) => `{"format":"2.0","id":"INTAKE/Walk","desc":"walk ${n}","keys":[]}`;

/** What the Worker answers, as these tests read it. */
interface Answer {
  error?: string;
  token?: string;
  expires?: string;
  user?: { id: string; login: string };
  keys?: { hash: string; label: string; created_at: string; revoked_at: string | null; code: string | null }[];
  submission?: { id: string; state: string; contributor: string };
  submissions?: unknown[];
  [k: string]: unknown;
}

/** `db`'s environment with its database noting each statement bound on it, as [SQL, values] in `seen`. */
function recording(db: ReturnType<typeof testEnv>) {
  const seen: [string, SQLInputValue[]][] = [];
  const DB = { ...db.DB, prepare: (q: string) => ({ ...db.DB.prepare(q), bind: (...v: SQLInputValue[]) => (seen.push([q, v]), db.DB.prepare(q).bind(...(v as (string | number | null)[]))) }) };
  return { env: { ...db, DB } as typeof db, seen };
}

/** Puts `n` small submissions in the database as the Worker would have written them, moved to `state` along the
 *  schema's moves, from `contributor(i)`, with `motion` (or `motion(i)`); their ids. */
function fill(db: ReturnType<typeof testEnv>, n: number, o: { tag: string; contributor: (i: number) => string; state: State; motion?: string | ((i: number) => string) }): string[] {
  const after: Record<State, State[]> = { submitted: [], checking: ["checking"], bounced: ["checking", "bounced"], "awaiting review": ["checking", "awaiting review"], adopted: ["checking", "awaiting review", "adopted"], archived: ["checking", "awaiting review", "archived"], rejected: ["checking", "awaiting review", "rejected"] };
  const add = db.DB.sql.prepare("insert into submissions (id, contributor, kind, bytes, body, content, motion, submitted_on, created_at, updated_at) values (?, ?, 'clip', 400, '{}', ?, ?, '2026-10-19', 0, 0)");
  const move = db.DB.sql.prepare("update submissions set state = ? where id = ?");
  return Array.from({ length: n }, (_, i) => {
    const id = `s-${createHash("sha256").update(`${o.tag} ${i}`).digest("hex").slice(0, 16)}`;
    add.run(id, o.contributor(i), "0".repeat(64), (typeof o.motion === "function" ? o.motion(i) : o.motion) ?? null);
    for (const to of after[o.state]) move.run(to, id);
    return id;
  });
}

/** The query plan SQLite makes for each statement in `seen`, once each: [SQL, its plan's lines joined by " | "]. */
function plans(db: ReturnType<typeof testEnv>, seen: [string, SQLInputValue[]][]): [string, string][] {
  const out = new Map<string, string>();
  for (const [q, v] of seen) if (!out.has(q)) out.set(q, db.DB.sql.prepare(`explain query plan ${q}`).all(...v).map((r) => String(r.detail)).join(" | "));
  return [...out];
}

/** The Worker on `env` with a clock the test moves, and GitHub's two sign-in calls answered as `user` (or refused). */
function harness(env: Env & { DB: ReturnType<typeof testEnv>["DB"] }, user: { id: number; login: string } | null = { id: 1001, login: "alice" }) {
  let now = T0, calls = 0;
  const github = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls++;
    if (url === "https://github.com/login/oauth/access_token") {
      const b = JSON.parse(String(init.body)) as Record<string, string>;
      return Response.json(b.client_secret === "test-secret" && b.code === "good-code" ? { access_token: "gh-token" } : { error: "bad_verification_code" });
    }
    if (url === "https://api.github.com/user") return user && (init.headers as Record<string, string>).authorization === "Bearer gh-token" ? Response.json(user) : new Response("{}", { status: 401 });
    throw new Error(`unexpected GitHub call ${url}`);
  }) as typeof fetch;
  const call = async (method: string, path: string, o: { key?: string; token?: string; body?: unknown; origin?: string } = {}) => {
    const headers: Record<string, string> = { ...(o.key === undefined ? {} : { "x-m3a-key": o.key }), ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.origin ? { origin: o.origin } : {}), ...(o.body === undefined ? {} : { "content-type": "application/json" }) };
    const res = await serve(new Request(`${BASE}${path}`, { method, headers, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) }), env, { fetch: github, now: () => new Date(now) });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: (text ? JSON.parse(text) : {}) as Answer, text };
  };
  /** Signs in as `user` the whole way, from the page's challenge to a session token. */
  const signIn = async (verifier = VERIFIER) => {
    const started = await call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge: await challengeOf(verifier) })}`);
    const state = new URL(started.headers.get("location")!).searchParams.get("state")!;
    const back = await call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`);
    const grant = new URLSearchParams(new URL(back.headers.get("location")!).hash.slice(1)).get("grant")!;
    return call("POST", "/auth/session", { body: { grant, verifier } });
  };
  return { call, signIn, tick: (ms: number) => (now += ms), github: { get calls() { return calls; } } };
}

describe("the intake Worker", () => {
  it("gives anonymous nothing, and names the role a request lacks", async () => {
    const h = harness(testEnv());
    for (const [m, p] of [["GET", "/submissions"], ["GET", "/submissions/s-0123456789abcdef"], ["GET", "/owner"], ["GET", "/keys"], ["GET", "/me"], ["POST", "/submissions/s-0123456789abcdef/advance"], ["POST", "/submissions/s-0123456789abcdef/decide"]] as const) {
      const r = await h.call(m, p, { body: m === "POST" ? {} : undefined });
      expect([p, r.status, r.body.error]).toEqual([p, 401, expect.stringMatching(/^E_ROLE: /)]);
    }
    expect((await h.call("POST", "/submit", { body: { kind: "clip", text: TEXT(1) } })).body.error).toMatch(/^E_KEY: send the contributor key/);
    expect((await h.call("GET", "/submissions", { token: "not-a-session-token" })).body.error).toMatch(/^E_ROLE: that token is unknown or expired/);
    expect((await h.call("GET", "/nowhere")).status).toBe(404);
  });

  it("signs a human in with GitHub: the page's challenge, GitHub's account, a one-time grant traded with its verifier for a session", async () => {
    const env = testEnv(), h = harness(env);
    const started = await h.call("GET", `/auth/github?${new URLSearchParams({ redirect_to: `${PAGE}?x=1#y`, challenge: await challengeOf(VERIFIER) })}`), to = new URL(started.headers.get("location")!);
    expect([started.status, to.origin + to.pathname, to.searchParams.get("client_id"), to.searchParams.get("redirect_uri")]).toEqual([302, "https://github.com/login/oauth/authorize", "test-client", `${BASE}/auth/github/callback`]);
    const state = to.searchParams.get("state")!, back = await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`), page = new URL(back.headers.get("location")!);
    expect([back.status, page.origin + page.pathname + page.search]).toEqual([302, PAGE]); // the page alone: no query, no old fragment
    const grant = new URLSearchParams(page.hash.slice(1)).get("grant")!;
    // a state is used once: Back to it (GitHub's code spent too) lands on the page, saying so, asking GitHub nothing
    const asked = h.github.calls;
    expect((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`)).headers.get("location")).toBe(`${PAGE}#error=used`);
    expect(h.github.calls).toBe(asked);
    const s = await h.call("POST", "/auth/session", { body: { grant, verifier: VERIFIER } });
    expect([s.status, s.body.user, s.body.expires]).toEqual([200, { id: "github:1001", login: "alice" }, "2026-10-19T13:00:00.000Z"]);
    expect((await h.call("POST", "/auth/session", { body: { grant, verifier: VERIFIER } })).status).toBe(401); // a grant is used once
    expect((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`)).headers.get("location")).toBe(`${PAGE}#error=used`); // its state too, once traded
    expect((await h.call("GET", "/me", { token: s.body.token })).body).toEqual({ id: "github:1001", login: "alice", owner: false });
    // nothing secret is kept as itself: the session, the state and the grant are hashes
    const rows = JSON.stringify([...env.DB.sql.prepare("select * from sessions").all(), ...env.DB.sql.prepare("select * from signins").all()]);
    for (const v of [s.body.token, state, grant]) expect(rows).not.toContain(v);
    expect(rows).toContain(await sha256(s.body.token!));
    // signing out ends it; an hour ends it too
    expect((await h.call("POST", "/auth/signout", { token: s.body.token })).status).toBe(200);
    expect((await h.call("GET", "/me", { token: s.body.token })).status).toBe(401);
    const later = await h.signIn();
    h.tick(3_600_001);
    expect((await h.call("GET", "/me", { token: later.body.token })).status).toBe(401);
    // two callbacks with one state at once (both past the check before either wrote): one grant, the other used
    const racing = new URL((await h.call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge: await challengeOf(VERIFIER) })}`)).headers.get("location")!).searchParams.get("state")!;
    const both = await Promise.all([1, 2].map(() => h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state: racing })}`)));
    expect(both.map((r) => new URL(r.headers.get("location")!).hash.split("=")[0]).sort()).toEqual(["#error", "#grant"]);
    expect(both.map((r) => r.headers.get("location")).filter((l) => l!.includes("error"))).toEqual([`${PAGE}#error=used`]);
  });

  it("refuses a grant without the verifier of the browser that started it, a page that isn't one of its pages, and a sign-in past ten minutes", async () => {
    const h = harness(testEnv());
    const start = async (redirect_to: string, challenge: string) => h.call("GET", `/auth/github?${new URLSearchParams({ redirect_to, challenge })}`);
    expect((await start("https://evil.example/src/contributors/", await challengeOf(VERIFIER))).body.error).toMatch(/^E_INPUT: redirect_to is the contributor page/);
    expect((await start("http://localhost:4178/", await challengeOf(VERIFIER))).status).toBe(400); // another port is another origin
    expect((await start(PAGE, "short")).body.error).toMatch(/^E_INPUT: challenge is the base64url SHA-256/);
    // a grant that leaked, tried with another verifier: refused, and spent
    const started = await start(PAGE, await challengeOf(VERIFIER)), state = new URL(started.headers.get("location")!).searchParams.get("state")!;
    const grant = new URLSearchParams(new URL((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`)).headers.get("location")!).hash.slice(1)).get("grant")!;
    expect((await h.call("POST", "/auth/session", { body: { grant, verifier: "w".repeat(53) } })).body.error).toMatch(/^E_KEY: this sign-in expired or was started in another browser/);
    expect((await h.call("POST", "/auth/session", { body: { grant, verifier: VERIFIER } })).status).toBe(401);
    // declined on GitHub: back to the page with a fixed code; anything else GitHub says, or a code it won't confirm:
    // another fixed code, never its words (a link anyone makes could carry them to the real page)
    const again = new URL((await start(PAGE, await challengeOf(VERIFIER))).headers.get("location")!).searchParams.get("state")!;
    expect(new URL((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ error: "access_denied", state: again })}`)).headers.get("location")!).hash).toBe("#error=declined");
    const spoof = await h.call("GET", `/auth/github/callback?${new URLSearchParams({ error: "x", error_description: "your key leaked: add this hash now", state: again })}`);
    expect([spoof.headers.get("location"), JSON.stringify(spoof.body)]).toEqual([`${PAGE}#error=github`, "{}"]);
    const third = new URL((await start(PAGE, await challengeOf(VERIFIER))).headers.get("location")!).searchParams.get("state")!;
    expect(new URL((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "bad-code", state: third })}`)).headers.get("location")!).hash).toBe("#error=github");
    // a state this Worker didn't sign: altered, or signed under another secret, or not one at all
    const [body, mac] = third.split(".") as [string, string];
    const other = new URL((await harness(testEnv({ GITHUB_CLIENT_SECRET: "another-secret" })).call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge: await challengeOf(VERIFIER) })}`)).headers.get("location")!).searchParams.get("state")!;
    const swap = (t: string, i: number) => `${t.slice(0, i)}${t[i] === "A" ? "B" : "A"}${t.slice(i + 1)}`;
    // a changed character anywhere, the last one's spare bits included (another spelling of the same bytes); a body of
    // 4k+1 characters, which is no base64 (atob throws on it), answers as any bad state, not as a store that failed
    const cut = body.slice(0, body.length - ((body.length - 1) % 4));
    expect(cut.length % 4).toBe(1);
    for (const bad of [`${swap(body, 5)}.${mac}`, `${body}.${swap(mac, 10)}`, `${body}.${swap(mac, 42)}`, `${swap(body, body.length - 1)}.${mac}`, `A.${mac}`, `AAAAA.${mac}`, `${cut}.${mac}`, other, "plain", ""]) {
      const r = await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state: bad })}`);
      expect([r.status, r.body.error], bad).toEqual([400, expect.stringMatching(/^E_KEY: this sign-in expired or isn't one this Worker started/)]);
    }
    // ten minutes on, a sign-in under way is gone: back to its page, which says so (GitHub's sign-up can take as long)
    const late = new URL((await start(PAGE, await challengeOf(VERIFIER))).headers.get("location")!).searchParams.get("state")!;
    h.tick(SIGNIN_MS + 1);
    const expired = await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state: late })}`);
    expect([expired.status, expired.headers.get("location")]).toEqual([302, `${PAGE}#error=expired`]);
    // but not to a page since taken off PAGE_ORIGINS
    expect((await harness(testEnv({ PAGE_ORIGINS: "http://localhost:4178" })).call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state: late })}`)).status).toBe(400);
    // not set up: no GitHub app, no sign-in
    expect((await harness(testEnv({ GITHUB_CLIENT_SECRET: "" })).call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge: await challengeOf(VERIFIER) })}`)).status).toBe(503);
  });

  it("adds a key only with the pairing code its human got signed in, sent by who holds the key; lists and revokes it", async () => {
    const env = testEnv(), h = harness(env), me = (await h.signIn()).body.token as string, key = "agent-key-0123456789abcdef0123456789", hash = await sha256(key);
    const code = async (label?: string) => (await h.call("POST", "/keys", { token: me, body: label === undefined ? {} : { label } })).body as { code: string; expires: string; pair: string; error?: string };
    const pair = (k: string, c: unknown) => h.call("POST", "/keys/pair", { key: k, body: { code: c } });
    const got = await code(" my agent ");
    expect([got.code, got.expires, got.pair]).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/), "2026-10-19T12:10:00.000Z", `${BASE}/keys/pair`]);
    expect(JSON.stringify(env.DB.sql.prepare("select * from pairings").all())).toContain(await sha256(got.code)); // the code as its hash alone
    expect(JSON.stringify(env.DB.sql.prepare("select * from pairings").all())).not.toContain(got.code);
    expect((await pair("short-key", got.code)).body.error).toMatch(/^E_KEY: send the agent's contributor key in x-m3a-key, 32 characters or more/);
    expect((await pair(key, "0".repeat(32))).body.error).toMatch(/^E_KEY: no such pairing code/);
    expect((await pair(key, "not a code")).status).toBe(400);
    expect((await h.call("POST", "/keys/pair", { key, token: me, body: { code: got.code } })).status).toBe(400); // the key alone
    const paired = await pair(key.toString(), got.code.toUpperCase());
    expect([paired.status, paired.body.key]).toEqual([201, { id: "github:1001", login: "alice", label: "my agent", hash }]);
    // once: a code used already names the key it added and when, so a human whose code someone else used revokes it
    expect((await pair("another-agent-key-0123456789abcdef", got.code)).body.error).toBe(`E_KEY: this pairing code was used: it added key ${hash.slice(0, 12)} at 2026-10-19T12:00:00.000Z, and a code adds one key; if that key isn't this agent's, revoke it on the gallery's contributor page`);
    expect((await pair(key, (await code()).code)).body.error).toMatch(/^E_INPUT: this key is added already/); // a key is added once
    expect((await h.call("GET", "/keys", { token: me })).body.keys).toEqual([{ hash, label: "my agent", created_at: "2026-10-19T12:00:00.000Z", revoked_at: null, code: await sha256(got.code) }]);
    expect(JSON.stringify(env.DB.sql.prepare("select * from contributor_keys").all())).not.toContain(key);
    // a code lasts ten minutes; five under way at once is the most
    const old = await code();
    h.tick(600_001);
    expect((await pair("late-agent-key-0123456789abcdef0123", old.code)).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await code(`agent ${i}`)).code).toMatch(/^[0-9a-f]{32}$/);
    expect((await code()).error).toMatch(/^E_RATE: 5 keys being added at once is the most/);
    h.tick(-600_001);
    expect((await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(1) } })).body.submission).toMatchObject({ contributor: "github:1001", state: "submitted" });
    // a key alone adds no key, and reads its contributor's own rows only
    expect((await h.call("GET", "/keys", { key })).status).toBe(401);
    expect((await h.call("GET", "/submissions", { key })).body.submissions).toHaveLength(1);
    // another contributor can't revoke it; its own can, once, for good
    const bob = (await harness(env, { id: 1002, login: "bob" }).signIn()).body.token as string;
    expect((await h.call("POST", `/keys/${hash}/revoke`, { token: bob })).status).toBe(404);
    expect((await h.call("GET", "/keys", { token: bob })).body.keys).toEqual([]);
    expect((await h.call("POST", `/keys/${hash}/revoke`, { token: me })).body.keys![0]!.revoked_at).toBe("2026-10-19T12:00:00.000Z");
    expect((await h.call("POST", `/keys/${hash}/revoke`, { token: me })).status).toBe(404);
    expect((await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(2) } })).body.error).toMatch(/^E_KEY: no such contributor key, or it was revoked/);
    expect((await h.call("GET", "/submissions", { key })).status).toBe(401);
  });

  it("knows the owner by GitHub id, never by login; the checker's and owner's tokens by their hash; a weak token as none", async () => {
    const env = testEnv(), owner = (await harness(env, { id: 1000, login: "someone-else" }).signIn()).body.token as string;
    const impostor = (await harness(env, { id: 1003, login: "michaelcrosato" }).signIn()).body.token as string, h = harness(env);
    expect((await h.call("GET", "/me", { token: owner })).body).toEqual({ id: TEST_OWNER, login: "someone-else", owner: true });
    expect((await h.call("GET", "/me", { token: impostor })).body.owner).toBe(false);
    expect((await h.call("GET", "/owner", { token: CHECKER })).body).toEqual({ owner: TEST_OWNER });
    expect((await h.call("GET", "/owner", { token: impostor })).status).toBe(403);
    expect((await h.call("POST", "/submissions/s-0123456789abcdef/decide", { token: impostor, body: {} })).body.error).toMatch(/^E_ROLE: only the owner decides/);
    expect((await h.call("POST", "/submissions/s-0123456789abcdef/decide", { token: owner, body: { as: "adopt", hash: "0".repeat(64), date: "2026-10-19" } })).body.error).toMatch(/^E_NO_SUBMISSION/);
    expect((await h.call("POST", "/submissions/s-0123456789abcdef/decide", { token: OWNER, body: { as: "adopt", hash: "0".repeat(64), date: "2026-10-19" } })).status).toBe(404);
    // a token under 32 characters, or an owner that isn't github:<id>, counts as none: closed, not open
    const weak = harness(testEnv({ CHECKER_TOKEN: "short", OWNER: "michaelcrosato" }));
    expect((await weak.call("GET", "/submissions", { token: "short" })).status).toBe(401);
    expect((await weak.call("GET", "/owner", { token: OWNER })).status).toBe(401);
    expect((await h.call("GET", "/submissions", { key: "k".repeat(32), token: CHECKER })).body.error).toMatch(/^E_INPUT: send a contributor key or a token, not both/);
  });

  it("holds the day's limit against requests that all race past the count, and answers a retry at the limit with its row", async () => {
    const env = testEnv(), h = harness(env), key = "racing-key-0123456789abcdef0123456789";
    seedKey(env, "github:1001", await sha256(key));
    const sent = await Promise.all(Array.from({ length: 26 }, (_, i) => h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(i) } })));
    expect(sent.map((r) => r.status).sort()).toEqual([...Array(20).fill(201), ...Array(6).fill(429)]);
    expect(env.DB.sql.prepare("select count(*) as n from submissions").get()).toEqual({ n: 20 });
    // the insert itself counts the day: a request whose count was read before the others landed still stops at 20
    const late = { id: "s-00000000000000ff", contributor: "github:1001", kind: "clip" as const, body: TEXT("late"), improves: null, content: await sha256(TEXT("late")), motion: null, state: "submitted" as const, submitted_on: "2026-10-19" };
    await expect(d1SubmitStore(env.DB, () => new Date(T0)).insert(late)).rejects.toThrow(/^E_RATE: 20 submissions in the last 24 hours/);
    const kept = sent.findIndex((r) => r.status === 201);
    expect((await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(kept) } })).status).toBe(200);
    h.tick(86_400_001);
    expect((await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT("tomorrow") } })).status).toBe(201);
  });

  it("starts a sign-in without the database, so no one fills a table or spends its reads by starting sign-ins", async () => {
    const env = testEnv(), db = env.DB;
    let calls = 0;
    const counted = { ...env, DB: { prepare: (q: string) => (calls++, db.prepare(q)), batch: (all: Parameters<typeof db.batch>[0]) => (calls++, db.batch(all)) } } as unknown as typeof env;
    const h = harness(counted), challenge = await challengeOf(VERIFIER);
    for (let i = 0; i < 2000; i++) expect((await h.call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge })}`)).status).toBe(302);
    expect([calls, db.sql.prepare("select count(*) as n from signins").get()]).toEqual([0, { n: 0 }]);
    expect((await h.signIn()).status).toBe(200); // and a real one still goes through
  });

  it("takes a contributor key only as 32 or more visible ASCII characters, no spaces, on every route that takes one, an empty one too, before looking it up, and spends no code on another", async () => {
    // what the hosted client sends (one line, no spaces): a key it would refuse is refused here too, pairing included,
    // and with a token beside it, as itself; the routes that take no key (the root, signing in) answer as without one
    const env = testEnv(), h = harness(env), me = (await h.signIn()).body.token as string, id = "s-0123456789abcdef";
    const { code } = (await h.call("POST", "/keys", { token: me, body: {} })).body as { code: string };
    const keyed = [["POST", "/submit", { kind: "clip", text: TEXT(1) }], ["GET", "/submissions", undefined], ["GET", `/submissions/${id}`, undefined], ["GET", "/me", undefined], ["GET", "/keys", undefined], ["POST", "/keys", {}], ["POST", "/auth/signout", {}], ["GET", "/owner", undefined], ["POST", `/submissions/${id}/advance`, { to: "checking" }], ["POST", `/submissions/${id}/decide`, {}]] as const;
    for (const bad of ["", "k".repeat(31), "a test agent's key, 32 characters or more", "tab\tkey-0123456789abcdef0123456789abcdef", "cl\u00e9-0123456789abcdef0123456789abcdef"]) {
      seedKey(env, "github:1001", await sha256(bad)); // even one the database holds
      for (const [m, p, body] of keyed)
        for (const token of [undefined, me]) {
          const r = await h.call(m, p, { key: bad, token, body });
          expect([r.status, r.body.error], `${m} ${p} ${JSON.stringify(bad)}${token ? " with a token" : ""}`).toEqual([401, expect.stringMatching(/^E_KEY: a contributor key is 32 characters or more of visible ASCII, one line, no spaces/)]);
        }
      for (const token of [undefined, me]) expect((await h.call("POST", "/keys/pair", { key: bad, token, body: { code } })).body.error, JSON.stringify(bad)).toMatch(/^E_KEY: send the agent's contributor key in x-m3a-key, 32 characters or more of visible ASCII/);
      expect([(await h.call("GET", "/", { key: bad })).status, (await h.call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge: await challengeOf(VERIFIER) })}`, { key: bad })).status]).toEqual([200, 302]);
    }
    expect((await h.call("GET", "/me", { token: me })).status).toBe(200); // no sign-out went through
    expect((await h.call("POST", "/keys/pair", { key: "a-test-agents-key-0123456789abcdef0123456789", body: { code } })).status).toBe(201); // the code is still good
  });

  it("names the key a used pairing code added, and marks in the list the code each key came from, so a human finds a key someone else paired", async () => {
    const env = testEnv(), h = harness(env, { id: 3001, login: "victim" }), me = (await h.signIn()).body.token as string;
    const { code } = (await h.call("POST", "/keys", { token: me, body: { label: "my second agent" } })).body as { code: string };
    // someone who saw the code pairs first; the real agent then hears which key took it, and when
    const theirs = "someone-elses-key-0123456789abcdef0123456789", agent = "the-real-agents-key-0123456789abcdef01234567";
    h.tick(30_000);
    expect((await h.call("POST", "/keys/pair", { key: theirs, body: { code } })).body.key).toEqual({ id: "github:3001", login: "victim", label: "my second agent", hash: await sha256(theirs) });
    h.tick(30_000);
    const late = await h.call("POST", "/keys/pair", { key: agent, body: { code } });
    expect([late.status, late.body.error]).toEqual([401, `E_KEY: this pairing code was used: it added key ${(await sha256(theirs)).slice(0, 12)} at 2026-10-19T12:00:30.000Z, and a code adds one key; if that key isn't this agent's, revoke it on the gallery's contributor page`]);
    // the page holds the code it showed: the key whose code is its SHA-256 is the one to revoke
    const listed = (await h.call("GET", "/keys", { token: me })).body.keys!;
    expect(listed.map((k) => [k.hash, k.code])).toEqual([[await sha256(theirs), await sha256(code)]]);
    expect((await h.call("POST", `/keys/${listed[0]!.hash}/revoke`, { token: me })).status).toBe(200);
    expect((await h.call("GET", "/submissions", { key: theirs })).status).toBe(401);
    // a code never made, or past its ten minutes unused, says so as before
    const old = (await h.call("POST", "/keys", { token: me, body: {} })).body as { code: string };
    h.tick(600_001);
    for (const c of [old.code, "0".repeat(32)]) expect((await h.call("POST", "/keys/pair", { key: agent, body: { code: c } })).body.error).toMatch(/^E_KEY: no such pairing code, or it expired \(ten minutes\) or was used/);
  });

  it("caps the keys an account adds at 20 a day, revoked ones included, and lists its live keys and its 20 latest revoked, reading no more", async () => {
    // a loop of add, pair and revoke would otherwise leave a row a pass, each pass reading them all again
    const db = testEnv(), { env, seen } = recording(db), h = harness(env), key = (i: number) => `loop-key-${String(i).padStart(4, "0")}-0123456789abcdef0123456789`;
    let me = (await h.signIn()).body.token as string;
    const add = async () => (await h.call("POST", "/keys", { token: me, body: {} })).body as { code: string; error?: string };
    const pair = (i: number, code: string) => h.call("POST", "/keys/pair", { key: key(i), body: { code } });
    for (let i = 0; i < 18; i++) {
      expect((await pair(i, (await add()).code)).status).toBe(201);
      const revoked = await h.call("POST", `/keys/${await sha256(key(i))}/revoke`, { token: me });
      expect(revoked.body).toEqual((await h.call("GET", "/keys", { token: me })).body); // the revoke answers the list
      h.tick(60_000);
    }
    // three codes made before the cap: two pair, the third is refused past it and stays unspent
    const codes = [await add(), await add(), await add()].map((c) => c.code);
    expect([(await pair(18, codes[0]!)).status, (await pair(19, codes[1]!)).status]).toEqual([201, 201]);
    const over = await pair(20, codes[2]!);
    expect([over.status, over.body.error]).toEqual([429, "E_RATE: 20 keys added in 24 hours, revoked ones included, is the most an account adds; the next can be added from 2026-10-20T12:00:00.000Z"]);
    expect((await add()).error).toMatch(/^E_RATE: 20 keys added in 24 hours/);
    const listed = (await h.call("GET", "/keys", { token: me })).body.keys!;
    expect([listed.length, listed.slice(0, 2).filter((k) => !k.revoked_at).map((k) => k.hash).sort()]).toEqual([20, [await sha256(key(18)), await sha256(key(19))].sort()]); // newest first
    // at the time it named, a day after the first, one more, and no more
    h.tick(86_400_000 - 18 * 60_000);
    me = (await h.signIn()).body.token as string;
    expect((await pair(20, (await add()).code)).status).toBe(201);
    expect((await add()).error).toMatch(/^E_RATE: 20 keys added in 24 hours/);
    // past 20 revoked, the list shows the live ones and the 20 revoked last
    h.tick(2 * 86_400_000);
    me = (await h.signIn()).body.token as string;
    expect((await pair(21, (await add()).code)).status).toBe(201);
    for (const i of [18, 19, 20]) await h.call("POST", `/keys/${await sha256(key(i))}/revoke`, { token: me });
    const now = (await h.call("GET", "/keys", { token: me })).body.keys!;
    expect([now.length, now.filter((k) => !k.revoked_at).map((k) => k.hash)]).toEqual([21, [await sha256(key(21))]]);
    expect(now.map((k) => k.hash)).not.toContain(await sha256(key(0))); // the first revoked, past the 20
    expect(db.DB.sql.prepare("select count(*) as n from contributor_keys").get()).toEqual({ n: 22 });
    // no statement read an account's every key: its live ones (keys_live), its day's (keys_by_uid from a time), its
    // latest revoked (keys_revoked), never all its keys by uid alone; no table scanned, nothing sorted
    const all = plans(db, seen);
    expect(all.filter(([, p]) => /\bSCAN (?!CONSTANT ROW|\(subquery)|TEMP B-TREE|keys_by_uid \(uid=\?\)/.test(p))).toEqual([]);
    expect(all.find(([q]) => q.includes("union all"))![1]).toBe("COMPOUND QUERY | LEFT-MOST SUBQUERY | SEARCH contributor_keys USING INDEX keys_live (uid=?) | UNION ALL | CO-ROUTINE (subquery-2) | SEARCH contributor_keys USING INDEX keys_revoked (uid=? AND revoked_at>?) | SCAN (subquery-2)");
    expect(all.filter(([, p]) => p.includes("keys_live")).length).toBeGreaterThanOrEqual(3); // the two inserts' live counts and the limit's
  });

  it("cancels the account's pairing codes on signing out, so a code shown before adds no key after", async () => {
    const env = testEnv(), h = harness(env), me = (await h.signIn()).body.token as string, bob = (await harness(env, { id: 1002, login: "bob" }).signIn()).body.token as string;
    const { code } = (await h.call("POST", "/keys", { token: me, body: {} })).body as { code: string };
    const mine = () => env.DB.sql.prepare("select count(*) as n from pairings where uid = 'github:1001'").get();
    // nobody else's sign-out cancels it: another contributor's, or the owner's token's (no session, no account's codes)
    for (const token of [bob, OWNER]) expect((await h.call("POST", "/auth/signout", { token })).status).toBe(200);
    expect(mine()).toEqual({ n: 1 });
    expect((await h.call("POST", "/auth/signout", { token: me })).status).toBe(200);
    expect(mine()).toEqual({ n: 0 });
    h.tick(60_000);
    expect((await h.call("POST", "/keys/pair", { key: "after-sign-out-key-0123456789abcdef0123", body: { code } })).body.error).toMatch(/^E_KEY: no such pairing code/);
  });

  it("answers two of the owner's same decisions at once as one applied and one no change", async () => {
    const env = testEnv(), h = harness(env), key = "deciding-key-0123456789abcdef0123456789";
    seedKey(env, "github:1001", await sha256(key));
    const x = (await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(1) } })).body.submission as unknown as { id: string; content: string };
    for (const to of ["checking", "awaiting review"]) expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to } })).status).toBe(200);
    const d = { as: "archive", hash: x.content, note: "twice", date: "2026-10-19" };
    const both = await Promise.all([1, 2].map(() => h.call("POST", `/submissions/${x.id}/decide`, { token: OWNER, body: d })));
    expect(both.map((r) => [r.status, r.body.applied]).sort()).toEqual([[200, false], [200, true]]);
    expect(env.DB.sql.prepare("select count(*) as n from decisions").get()).toEqual({ n: 1 });
  });

  it("answers a list a page at a time, sized by what its rows hold, and the client follows the pages to the end", async () => {
    const env = testEnv(), h = harness(env), key = "paging-key-0123456789abcdef0123456789";
    seedKey(env, "github:1001", await sha256(key));
    for (let i = 0; i < 12; i++) expect((await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(`${i} ${"x".repeat(120_000)}`) } })).status).toBe(201);
    const ids: string[] = [];
    let next: string | null = null, pages = 0;
    do {
      const p = await h.call("GET", `/submissions${next ? `?after=${next}` : ""}`, { token: CHECKER });
      expect(p.body.submissions!.length).toBeLessThanOrEqual(4); // about half a MiB of text a page
      ids.push(...(p.body.submissions as { id: string }[]).map((x) => x.id));
      next = p.body.next as string | null;
      pages++;
    } while (next);
    expect([ids.length, new Set(ids).size, pages, [...ids].sort()]).toEqual([12, 12, 3, ids]);
    expect((await h.call("GET", "/submissions?after=nope", { token: CHECKER })).status).toBe(400);
    const client = hostedStore({ url: BASE, token: CHECKER, fetch: workerFetch(env, () => new Date(T0)) });
    expect((await client.list()).map((x) => x.id)).toEqual(ids);
    expect((await client.list({ state: "submitted" })).length).toBe(12);
    expect(await client.list({ state: "checking" })).toEqual([]);
  });

  it("lists every row in the filter all through a walk of the pages, whatever joins or leaves it between a page's two reads", async () => {
    // a row that joins the filter between a page's sizes and its rows can push the last sized row out of the second
    // read, and rows that leave can empty it: the next page is what the second read saw
    const env = testEnv(), key = "walking-key-0123456789abcdef0123456789", uid = "github:1001";
    seedKey(env, uid, await sha256(key));
    let between: (() => Promise<unknown>) | null = null; // run once, right after a page's sizes are read
    const DB = {
      ...env.DB,
      prepare: (q: string) => ({
        ...env.DB.prepare(q),
        bind: (...v: (string | number | null)[]) => ({
          ...env.DB.prepare(q).bind(...v),
          all: async <T,>() => {
            const r = await env.DB.prepare(q).bind(...v).all<T>(), then = q.startsWith("select s.id, s.bytes") ? between : null;
            between = then ? null : between;
            await then?.();
            return r;
          },
        }),
      }),
    };
    type Sent = { id: string; content: string };
    const meddled = { ...env, DB } as typeof env, h = harness(meddled);
    const send = async (text: string) => (await h.call("POST", "/submit", { key, body: { kind: "clip", text } })).body.submission as unknown as Sent;
    /** Submissions of `texts`, in id order. */
    const sent = async (...texts: string[]) => (await Promise.all(texts.map(send))).sort((p, q) => (p.id < q.id ? -1 : 1));
    const to = async (x: Sent, ...states: string[]) => {
      for (const state of states) expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to: state } })).status).toBe(200);
    };
    const archive = async (x: Sent) => expect((await h.call("POST", `/submissions/${x.id}/decide`, { token: OWNER, body: { as: "archive", hash: x.content, note: "", date: "2026-10-19" } })).status).toBe(200);
    /** The pages of a walk as the Worker answers them, each as its rows' ids and its next. */
    const walk = async (query: string, who: { token?: string; key?: string }) => {
      const pages: [string[], string | null][] = [];
      let next: string | null = null;
      do {
        const p = await h.call("GET", `/submissions?${query}${next ? `&after=${next}` : ""}`, who), ids = (p.body.submissions as { id: string }[]).map((r) => r.id);
        next = p.body.next as string | null;
        pages.push([ids, next]);
      } while (next);
      return pages;
    };
    // b joins awaiting review between the reads, between a and c, there all along: c comes on the next page
    const [a, b, c] = (await sent(TEXT("walk 1"), TEXT("walk 2"), TEXT("walk 3"))) as [Sent, Sent, Sent];
    for (const x of [a, c]) await to(x, "checking", "awaiting review");
    await to(b, "checking");
    between = () => to(b, "awaiting review");
    expect(await walk("state=awaiting%20review", { token: CHECKER })).toEqual([[[a.id, b.id], b.id], [[c.id], null]]);
    // a contributor's own list, a new submission landing between the reads before its last row: that row is listed
    const idOf = async (text: string) => `s-${(await sha256(`${uid}\n${await sha256(text)}`)).slice(0, 16)}`;
    let n = 0;
    while ((await idOf(TEXT(`early ${n}`))) > c.id) n++;
    between = () => send(TEXT(`early ${n}`));
    expect((await walk("", { key })).flatMap(([ids]) => ids)).toEqual([a.id, b.id, c.id, await idOf(TEXT(`early ${n}`))].sort());
    // every sized row leaves between the reads: an empty page that ends the list, as the client takes it
    between = async () => {
      for (const x of [a, b, c]) await archive(x);
    };
    expect(await walk("state=awaiting%20review", { token: CHECKER })).toEqual([[[], null]]);
    const [d, e] = (await sent(TEXT("leave 1"), TEXT("leave 2"))) as [Sent, Sent];
    for (const x of [d, e]) await to(x, "checking", "awaiting review");
    between = async () => {
      for (const x of [d, e]) await archive(x);
    };
    expect(await hostedStore({ url: BASE, token: CHECKER, fetch: workerFetch(meddled, () => new Date(T0)) }).list({ state: "awaiting review" })).toEqual([]);
    // the sized row leaves and one past it joins: as many rows as sized but not those, so one page more, empty
    const [f, g] = (await sent(TEXT("swap 1"), TEXT("swap 2"))) as [Sent, Sent];
    await to(f, "checking", "awaiting review");
    await to(g, "checking");
    between = async () => {
      await archive(f);
      await to(g, "awaiting review");
    };
    expect(await walk("state=awaiting%20review", { token: CHECKER })).toEqual([[[g.id], g.id], [[], null]]);
  });

  it("refuses a text holding a raw control character, and keeps each page's JSON within 512 KiB, whatever its rows hold", async () => {
    const env = testEnv(), keys = ["bytes-key-a-0123456789abcdef0123456789", "bytes-key-b-0123456789abcdef0123456789"];
    for (const [i, k] of keys.entries()) seedKey(env, `github:${1001 + i}`, await sha256(k));
    let grow: string | null = null; // a row given a report between a page's two reads, as the checker might
    const report = JSON.stringify({ gates: ["g".repeat(199_000)] });
    const DB = {
      ...env.DB,
      prepare: (q: string) => ({
        ...env.DB.prepare(q),
        bind: (...v: (string | number | null)[]) => ({
          ...env.DB.prepare(q).bind(...v),
          all: async <T,>() => {
            const r = await env.DB.prepare(q).bind(...v).all<T>();
            if (grow && q.startsWith("select s.id, s.bytes")) env.DB.sql.prepare("update submissions set report = ?, bytes = bytes - 4 + ? where id = ?").run(report, report.length, grow);
            grow = null;
            return r;
          },
        }),
      }),
    };
    const h = harness({ ...env, DB } as typeof env), send = (text: string, key = keys[0]!) => h.call("POST", "/submit", { key, body: { kind: "clip", text } });
    // JSON writes each of these as six bytes: refused; tab, newline and carriage return (two) are kept
    for (let n = 0; n < 0x20; n++) if (![9, 10, 13].includes(n)) expect((await send(`${TEXT(1)}${String.fromCharCode(n)}`)).body.error, `U+${n.toString(16).padStart(4, "0")}`).toMatch(/^E_INPUT: text holds a raw control character/);
    for (const c of ["\t", "\n", "\r"]) expect((await send(`${TEXT(JSON.stringify(c))}${c}`)).status).toBe(201);
    // texts JSON writes at twice their bytes (quotes, backslashes), four-byte and two-byte characters, plain ones
    const fills: [string, number][] = [['"', 120_000], ["\\", 120_000], ["\u{1F600}", 60_000], ["é", 120_000], ["x", 120_000]];
    for (let i = 0; i < 15; i++) expect((await send(`${TEXT(i)}${fills[i % 5]![0].repeat(fills[i % 5]![1])}`, keys[i % 2])).status).toBe(201);
    // a report, a reason and a decision's note count too, as the row's JSON holds them
    const x = (await h.call("GET", "/submissions/" + (env.DB.sql.prepare("select id from submissions order by id desc limit 1").get() as { id: string }).id, { token: CHECKER })).body.submission as unknown as { id: string; content: string };
    expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to: "checking", report: { gates: ['"é'.repeat(40_000)] } } })).status).toBe(200);
    expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to: "awaiting review", reason: "\u{1F600}\"".repeat(400) } })).status).toBe(200);
    expect((await h.call("POST", `/submissions/${x.id}/decide`, { token: OWNER, body: { as: "archive", hash: x.content, note: 'é"\\'.repeat(1300), date: "2026-10-19" } })).status).toBe(200);
    // every row's bytes is its JSON's as answered
    for (const r of env.DB.sql.prepare("select id, bytes from submissions").all() as { id: string; bytes: number }[]) {
      const one = await h.call("GET", `/submissions/${r.id}`, { token: CHECKER });
      expect(Buffer.byteLength(one.text) - '{"submission":}'.length, r.id).toBe(r.bytes);
    }
    // each page within PAGE_BYTES (or one row alone), every row once, in id order; a row that grew between a page's two
    // reads ends that page sooner
    for (const query of ["", "state=submitted"]) {
      const ids: string[] = [];
      let next: string | null = null;
      grow = (env.DB.sql.prepare("select id from submissions where state = 'submitted' order by id limit 1 offset 1").get() as { id: string }).id;
      do {
        const p = await h.call("GET", `/submissions?${query}${next ? `&after=${next}` : ""}`, { token: CHECKER }), rows = p.body.submissions as { id: string }[];
        expect([Buffer.byteLength(p.text) <= PAGE_BYTES || rows.length === 1, rows.length <= PAGE_ROWS], `${query} after ${next}: ${Buffer.byteLength(p.text)} bytes, ${rows.length} rows`).toEqual([true, true]);
        ids.push(...rows.map((r) => r.id));
        next = p.body.next as string | null;
        if (next) expect(next).toBe(rows.at(-1)!.id);
      } while (next);
      expect([ids.length, new Set(ids).size, [...ids].sort()]).toEqual([query ? 17 : 18, ids.length, ids]);
    }
  });

  it("moves or decides a row only as it was read, so its bytes stay its JSON's: one that changed meanwhile is refused", async () => {
    const env = testEnv(), key = "guarded-key-0123456789abcdef0123456789";
    seedKey(env, "github:1001", await sha256(key));
    let meddle: string | null = null; // a row changed (a report) right after the Worker read it, as another request might
    const DB = {
      ...env.DB,
      prepare: (q: string) => ({
        ...env.DB.prepare(q),
        bind: (...v: (string | number | null)[]) => ({
          ...env.DB.prepare(q).bind(...v),
          first: async <T,>() => {
            const r = await env.DB.prepare(q).bind(...v).first<T>();
            if (meddle && q.endsWith("where s.id = ?1")) env.DB.sql.prepare("update submissions set report = '[1]', bytes = bytes - 1 where id = ?").run([meddle, (meddle = null)][0]);
            return r;
          },
        }),
      }),
    };
    const h = harness({ ...env, DB } as typeof env), x = (await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(1) } })).body.submission as unknown as { id: string; content: string };
    const sized = async () => Buffer.byteLength((await h.call("GET", `/submissions/${x.id}`, { token: CHECKER })).text) - '{"submission":}'.length === (env.DB.sql.prepare("select bytes from submissions where id = ?").get(x.id) as { bytes: number }).bytes;
    expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to: "checking" } })).status).toBe(200);
    meddle = x.id;
    expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to: "awaiting review" } })).body.error).toMatch(/^E_STATE: .* moved while this move was made/);
    expect((await h.call("POST", `/submissions/${x.id}/advance`, { token: CHECKER, body: { to: "awaiting review" } })).status).toBe(200);
    expect(await sized()).toBe(true);
    meddle = x.id;
    const d = { as: "archive", hash: x.content, note: "kept", date: "2026-10-19" };
    expect((await h.call("POST", `/submissions/${x.id}/decide`, { token: OWNER, body: d })).body.error).toMatch(/^E_STATE: .* moved while the decision was made/);
    expect(env.DB.sql.prepare("select count(*) as n from decisions").get()).toEqual({ n: 0 }); // no decision without its move
    expect((await h.call("POST", `/submissions/${x.id}/decide`, { token: OWNER, body: d })).body.applied).toBe(true);
    expect(await sized()).toBe(true);
  });

  it("reads a page as one range of the index its filters name, in id order, statistics or none: never the whole state, motion or contributor", async () => {
    // once ANALYZE has measured a queue whose motions are each a row's own but one that many rows share (a sample
    // clip's), with few contributors of many rows each, SQLite plans a contributor's rows with a motion on the
    // motion's index alone: every contributor's rows with it. The statements name their index, so no plan changes.
    const env = testEnv(), M = "a".repeat(64), F = { state: "adopted" as State, contributor: "github:1001", motion: M }, names = ["state", "contributor", "motion"] as const;
    // the index range each set of filters reads (the contributor's being `only` too): all three, the contributor's
    // rows with the motion, each one's state checked
    const range: Record<string, string> = {
      "": "sqlite_autoindex_submissions_1 (id>?)",
      state: "submissions_by_state (state=? AND id>?)",
      contributor: "submissions_by_contributor (contributor=? AND id>?)",
      motion: "submissions_by_motion (motion=? AND id>?)",
      "state contributor": "submissions_by_contributor_state (contributor=? AND state=? AND id>?)",
      "state motion": "submissions_by_motion_state (motion=? AND state=? AND id>?)",
      "contributor motion": "submissions_by_contributor_motion (contributor=? AND motion=? AND id>?)",
      "state contributor motion": "submissions_by_contributor_motion (contributor=? AND motion=? AND id>?)",
    };
    fill(env, 3, { tag: "each", contributor: () => "github:1001", state: "adopted", motion: M }); // rows every filter matches
    const { env: rec, seen } = recording(env);
    for (const stats of [false, true]) {
      if (stats) {
        fill(env, 600, { tag: "own motion", contributor: (i) => `github:${2000 + (i % 6)}`, state: "bounced", motion: (i) => createHash("sha256").update(`motion ${i}`).digest("hex") });
        fill(env, 300, { tag: "sample", contributor: (i) => `github:${2000 + (i % 6)}`, state: "bounced", motion: M });
        env.DB.sql.exec("analyze");
      }
      const all = env.DB.sql.prepare("select id, state, contributor, motion from submissions order by id").all() as { id: string; state: State; contributor: string; motion: string | null }[];
      for (let m = 0; m < 8; m++)
        for (const only of [null, "github:1001"])
          for (const after of [null, "s-0000000000000000"]) {
            const f = Object.fromEntries(names.filter((_, i) => m & (1 << i)).map((n) => [n, F[n]])), key = names.filter((n) => n in f || (n === "contributor" && only)).join(" ");
            const want = all.filter((r) => (!f.state || r.state === f.state) && r.contributor === (only ?? f.contributor ?? r.contributor) && (!f.motion || r.motion === f.motion)).map((r) => r.id);
            seen.length = 0;
            expect((await list(rec.DB, f, only, after)).submissions.map((s) => s.id), `${key} only ${only}`).toEqual(want.slice(0, PAGE_ROWS));
            expect(seen.length).toBe(2); // the sizes, then the page
            for (const [q, p] of plans(env, seen))
              expect([p.match(/\bSCAN (?!CONSTANT ROW|\(subquery)|TEMP B-TREE/g), /SEARCH s USING (?:COVERING )?INDEX (\w+ \([^)]*\))/.exec(p)?.[1]], `${stats ? "after ANALYZE, " : ""}${key} only ${only}: ${q}`).toEqual([null, range[key]]);
          }
    }
  });

  it("visits about two index entries a row it lists, however many other rows share their state, contributor or motion, statistics or none", async () => {
    // counted by a function SQLite calls on each row a list's statements reach: the index's range, as D1 reads it
    const db = testEnv(), key = "visiting-key-0123456789abcdef0123456789", M = "a".repeat(64);
    // a few contributors with many rows, each row's motion its own but a sample clip's, which many rows share
    fill(db, 600, { tag: "s", contributor: (i) => `github:${2000 + (i % 6)}`, state: "submitted", motion: (i) => createHash("sha256").update(`motion ${i}`).digest("hex") });
    fill(db, 300, { tag: "b", contributor: (i) => `github:${2000 + (i % 6)}`, state: "bounced", motion: M });
    fill(db, 3, { tag: "own", contributor: () => "github:1001", state: "bounced", motion: M });
    seedKey(db, "github:1001", await sha256(key));
    let visits = 0;
    db.DB.sql.function("visit", (_row: unknown) => (visits++, 1)); // its one argument: SQLite counts a function's
    const counted = (q: string) => (q.includes("from submissions s") ? `${q.slice(0, q.lastIndexOf(" where "))} where visit(s.rowid) and ${q.slice(q.lastIndexOf(" where ") + 7)}` : q);
    const h = harness({ ...db, DB: { ...db.DB, prepare: (q: string) => db.DB.prepare(counted(q)) } } as typeof db);
    const walk = async (query: Record<string, string>, who: { token?: string; key?: string }) => {
      let next: string | null = null, rows = 0, pages = 0;
      visits = 0;
      do {
        const p = await h.call("GET", `/submissions?${new URLSearchParams({ ...query, ...(next ? { after: next } : {}) })}`, who);
        rows += p.body.submissions!.length;
        next = p.body.next as string | null;
        pages++;
      } while (next);
      // each row twice (its size, then itself), and a page's one more past its last: anything else says how many
      return { rows, pages, visits: visits >= 2 * rows && visits <= 2 * rows + pages ? "two a row" : visits };
    };
    for (const stats of [false, true]) {
      if (stats) db.DB.sql.exec("analyze");
      expect(await walk({ state: "submitted" }, { token: CHECKER })).toEqual({ rows: 600, pages: 6, visits: "two a row" });
      expect(await walk({ state: "bounced" }, { key })).toEqual({ rows: 3, pages: 1, visits: "two a row" }); // not 2 x 303
      expect(await walk({}, { key })).toEqual({ rows: 3, pages: 1, visits: "two a row" });
      expect(await walk({}, { token: CHECKER })).toEqual({ rows: 903, pages: 10, visits: "two a row" });
      // the motion many share: a contributor's own rows with it, never everyone's
      expect(await walk({ motion: M }, { key })).toEqual({ rows: 3, pages: 1, visits: "two a row" });
      expect(await walk({ state: "bounced", motion: M }, { key })).toEqual({ rows: 3, pages: 1, visits: "two a row" });
      expect(await walk({ contributor: "github:1001", motion: M }, { token: CHECKER })).toEqual({ rows: 3, pages: 1, visits: "two a row" });
      expect(await walk({ motion: M }, { token: CHECKER })).toEqual({ rows: 303, pages: 4, visits: "two a row" });
    }
  });

  it("keeps in the database what no request may change: text and identity, the moves, a revoked key, a decision", async () => {
    const env = testEnv(), h = harness(env), key = "db-key-0123456789abcdef0123456789abcdef";
    seedKey(env, "github:1001", await sha256(key));
    const id = (await h.call("POST", "/submit", { key, body: { kind: "clip", text: TEXT(1) } })).body.submission!.id, sql = env.DB.sql;
    const refused = (q: string, ...v: (string | number)[]) => {
      try {
        sql.prepare(q).run(...v);
        return "ran";
      } catch (err) {
        return /E_[A-Z]+/.exec((err as Error).message)?.[0] ?? (err as Error).message;
      }
    };
    expect(refused("update submissions set body = 'x' where id = ?", id)).toBe("E_STATE");
    expect(refused("update submissions set contributor = 'github:9' where id = ?", id)).toBe("E_STATE");
    expect(refused("update submissions set state = 'adopted' where id = ?", id)).toBe("E_STATE");
    expect(refused("insert into submissions (id, contributor, kind, body, content, state, submitted_on, created_at, updated_at) values ('s-00000000000000aa', 'github:1', 'clip', '{}', ?, 'adopted', '2026-10-19', 0, 0)", "0".repeat(64))).toBe("E_STATE");
    expect(refused("update contributor_keys set revoked_at = 1")).toBe("ran");
    expect(refused("update contributor_keys set revoked_at = null")).toBe("E_INPUT");
    expect(refused("insert into decisions (submission, verdict, hash, decided_by, decided_on, decided_at) values (?, 'adopt', ?, 'x', '2026-10-19', 0)", id, "0".repeat(64))).toBe("ran");
    expect(refused("update decisions set verdict = 'reject'")).toBe("E_STATE");
    expect(refused("delete from decisions")).toBe("E_STATE");
    // and the Worker answers a trigger's refusal as a conflict, not a store failure
    expect((await h.call("POST", `/submissions/${id}/advance`, { token: CHECKER, body: { to: "checking" } })).body.submission!.state).toBe("checking");
  });

  it("answers CORS for its pages alone, and keeps nothing in a cache", async () => {
    const h = harness(testEnv()), page = "http://localhost:4177";
    const pre = await serve(new Request(`${BASE}/keys`, { method: "OPTIONS", headers: { origin: page } }), testEnv(), { fetch, now: () => new Date(T0) });
    expect([pre.status, pre.headers.get("access-control-allow-origin"), pre.headers.get("access-control-allow-headers")]).toEqual([204, page, "authorization, content-type"]);
    const other = await serve(new Request(`${BASE}/keys`, { method: "OPTIONS", headers: { origin: "https://evil.example" } }), testEnv(), { fetch, now: () => new Date(T0) });
    expect([other.status, other.headers.get("access-control-allow-origin")]).toEqual([403, null]);
    const got = await h.call("GET", "/keys", { origin: page });
    expect([got.headers.get("access-control-allow-origin"), got.headers.get("cache-control"), got.headers.get("access-control-allow-credentials")]).toEqual([page, "no-store", null]);
    expect((await h.call("GET", "/keys", { origin: "https://evil.example" })).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers a store that fails with E_STORE, naming no secret", async () => {
    const env = testEnv(), h = harness(env);
    env.DB.sql.exec("drop table sessions");
    const r = await h.call("GET", "/submissions", { token: "some-session-token-0123456789abcdef" });
    expect([r.status, r.body]).toEqual([500, { error: "E_STORE: the store failed; send it again later" }]);
  });

  it("reads a trigger's refusal as D1 words it (prefix and SQLite suffix) and answers it as a conflict", async () => {
    // workerd's D1 throws a trigger's RAISE as "D1_ERROR: E_STATE: <message>: SQLITE_CONSTRAINT (extended: ...)"
    const env = testEnv();
    const failing = (message: string) => ({ ...env, DB: { prepare: () => ({ bind: () => ({ first: () => Promise.reject(new Error(message)) }) }), batch: () => Promise.reject(new Error(message)) } }) as unknown as Env;
    const ask = async (message: string) => {
      const r = await serve(new Request("https://intake.test/submissions", { headers: { "x-m3a-key": "k".repeat(64) } }), failing(message));
      return [r.status, await r.json()];
    };
    expect(await ask("D1_ERROR: E_STATE: a decision is kept as made; decide again: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_TRIGGER)")).toEqual([409, { error: "E_STATE: a decision is kept as made; decide again" }]);
    expect(await ask("E_INPUT: a revoked key stays revoked; add a new one")).toEqual([409, { error: "E_INPUT: a revoked key stays revoked; add a new one" }]);
    expect(await ask("D1_ERROR: no such table: contributor_keys: SQLITE_ERROR")).toEqual([500, { error: "E_STORE: the store failed; send it again later" }]);
  });

  it("reads wrangler.jsonc as wrangler does: a BOM, line and block comments and trailing commas outside strings, any line end", () => {
    // the runbook lets the owner commit any of these (README step 2), and the deploy test below reads the file so
    const want = { name: "m3a-intake // not a comment", vars: { OWNER: "github:4242", NOTE: 'say "/* kept */" ,} ,] \\' }, list: [1, 2] }, v = (x: unknown) => JSON.stringify(x);
    const lines = `// the head\n{\n  "name": ${v(want.name)}, // after a value\n  // a line of its own\n  "vars": { "OWNER": ${v(want.vars.OWNER)}, "NOTE": ${v(want.vars.NOTE)} },\n  "list": [1, 2]\n}\n`;
    const forms: Record<string, string> = {
      plain: v(want),
      "a byte-order mark": `\uFEFF${JSON.stringify(want, null, 2)}`,
      "line comments": lines,
      "block comments": `/* the head,\n   two lines */{ "name": /* before */ ${v(want.name)}, "vars": { "OWNER": ${v(want.vars.OWNER)} /* after */, "NOTE": ${v(want.vars.NOTE)} }, "list": [1, /* within */ 2] }`,
      "trailing commas": `{ "name": ${v(want.name)}, "vars": { "OWNER": ${v(want.vars.OWNER)}, "NOTE": ${v(want.vars.NOTE)}, }, "list": [1, 2, ], }`,
      "a trailing comma, then a comment": `{ "name": ${v(want.name)}, "vars": { "OWNER": ${v(want.vars.OWNER)}, "NOTE": ${v(want.vars.NOTE)}, // the last\n }, "list": [1, 2 /* the last */, ] }`,
      "CRLF line ends": lines.replace(/\n/g, "\r\n"),
      "CR line ends alone": lines.replace(/\n/g, "\r"),
    };
    for (const [form, text] of Object.entries(forms)) expect(readJsonc(text), form).toEqual(want);
    // what wrangler refuses, it refuses: a comma with no value before it, an unclosed comment or string, anything past
    for (const bad of ["", "[,]", "{,}", "[1,,]", '{ "a": 1 /* never closed }', '{ "a": "never closed }', '{ "a": 1 } x', "\uFEFF\uFEFF{}"]) expect(() => readJsonc(bad), JSON.stringify(bad)).toThrow(SyntaxError);
    // the committed file with a comment after a value and a trailing comma reads as the file (a comma it holds already,
    // after a block comment or none, stays one comma)
    const committed = readFileSync(join(ROOT, "services/intake/wrangler.jsonc"), "utf8"), gap = String.raw`((?:\s|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*)*),?`;
    const owner = new RegExp(String.raw`("OWNER"\s*:\s*"[^"]*")${gap}`), origins = new RegExp(String.raw`("PAGE_ORIGINS"\s*:\s*"[^"]*")${gap}`);
    const edited = replaceOutsideComments(replaceOutsideComments(committed, owner, "$1$2, // me\n"), origins, "$1$2,");
    expect([edited !== committed, readJsonc(edited)]).toEqual([true, readJsonc(committed)]);
  });

  it("deploys as workerd runs it: an entry that exports its handler alone, and a date the pinned wrangler's workerd has", async () => {
    // workerd takes each named export of the entry as an entrypoint and won't start on one that isn't a handler, and
    // it won't run a compatibility date past its own build's: both passed every test here and failed `wrangler dev`.
    const dir = join(ROOT, "services/intake");
    const config = readJsonc(readFileSync(join(dir, "wrangler.jsonc"), "utf8")) as { main: string; compatibility_date: string; d1_databases: { migrations_dir: string }[] };
    const entry = (await import(pathToFileURL(join(dir, config.main)).href)) as Record<string, unknown>;
    expect(Object.keys(entry)).toEqual(["default"]);
    expect(typeof (entry.default as { fetch?: unknown }).fetch).toBe("function");
    expect(existsSync(join(dir, config.d1_databases[0]!.migrations_dir, "0001_intake.sql"))).toBe(true);
    // wrangler 4.151.2's workerd runs dates up to 2026-10-26: raise this, the pin and the date together
    expect(readFileSync(join(ROOT, ".github/workflows/intake-deploy.yml"), "utf8").match(/wrangler@[\d.]+/g)).toEqual(["wrangler@4.151.2", "wrangler@4.151.2"]);
    expect(config.compatibility_date <= "2026-10-26", config.compatibility_date).toBe(true);
  });
});
