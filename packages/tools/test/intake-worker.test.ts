// The intake Worker (services/intake/src/worker.ts, D156) on a stand-in for D1 over node:sqlite (./intake-d1.ts), its
// migrations applied: what the contract suite doesn't reach. Anonymous gets nothing anywhere; signing in with GitHub
// (a stand-in for GitHub's two calls) runs from the page's challenge to a session, refusing a grant without its
// verifier, a page that isn't one of PAGE_ORIGINS and an expired sign-in; a signed-in contributor adds, lists and
// revokes its own keys, stored hashed, and a revoked key submits nothing; the owner is a GitHub id, never a login;
// the day's limit holds against requests that race past the count; the database itself refuses what no request may
// do; CORS answers only the pages; a weak token counts as none.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { sha256 } from "../../../services/intake/src/handler.ts";
import { challengeOf, SIGNIN_MS } from "../../../services/intake/src/signin.ts";
import { d1SubmitStore } from "../../../services/intake/src/store.ts";
import { serve, type Env } from "../../../services/intake/src/worker.ts";
import { hostedStore } from "../src/intake/index.ts";
import { CHECKER, OWNER, seedKey, testEnv, TEST_OWNER, workerFetch } from "./intake-d1.ts";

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
  keys?: { hash: string; label: string; created_at: string; revoked_at: string | null }[];
  submission?: { id: string; state: string; contributor: string };
  submissions?: unknown[];
  [k: string]: unknown;
}

/** The Worker on `env` with a clock the test moves, and GitHub's two sign-in calls answered as `user` (or refused). */
function harness(env: Env & { DB: ReturnType<typeof testEnv>["DB"] }, user: { id: number; login: string } | null = { id: 1001, login: "alice" }) {
  let now = T0;
  const github = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    if (url === "https://github.com/login/oauth/access_token") {
      const b = JSON.parse(String(init.body)) as Record<string, string>;
      return Response.json(b.client_secret === "test-secret" && b.code === "good-code" ? { access_token: "gh-token" } : { error: "bad_verification_code" });
    }
    if (url === "https://api.github.com/user") return user && (init.headers as Record<string, string>).authorization === "Bearer gh-token" ? Response.json(user) : new Response("{}", { status: 401 });
    throw new Error(`unexpected GitHub call ${url}`);
  }) as typeof fetch;
  const call = async (method: string, path: string, o: { key?: string; token?: string; body?: unknown; origin?: string } = {}) => {
    const headers: Record<string, string> = { ...(o.key ? { "x-m3a-key": o.key } : {}), ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.origin ? { origin: o.origin } : {}), ...(o.body === undefined ? {} : { "content-type": "application/json" }) };
    const res = await serve(new Request(`${BASE}${path}`, { method, headers, ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }) }), env, { fetch: github, now: () => new Date(now) });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: (text ? JSON.parse(text) : {}) as Answer };
  };
  /** Signs in as `user` the whole way, from the page's challenge to a session token. */
  const signIn = async (verifier = VERIFIER) => {
    const started = await call("GET", `/auth/github?${new URLSearchParams({ redirect_to: PAGE, challenge: await challengeOf(verifier) })}`);
    const state = new URL(started.headers.get("location")!).searchParams.get("state")!;
    const back = await call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`);
    const grant = new URLSearchParams(new URL(back.headers.get("location")!).hash.slice(1)).get("grant")!;
    return call("POST", "/auth/session", { body: { grant, verifier } });
  };
  return { call, signIn, tick: (ms: number) => (now += ms) };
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
    expect((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`)).body.error).toMatch(/^E_KEY: this sign-in was used already/); // a state is used once
    const s = await h.call("POST", "/auth/session", { body: { grant, verifier: VERIFIER } });
    expect([s.status, s.body.user, s.body.expires]).toEqual([200, { id: "github:1001", login: "alice" }, "2026-10-19T13:00:00.000Z"]);
    expect((await h.call("POST", "/auth/session", { body: { grant, verifier: VERIFIER } })).status).toBe(401); // a grant is used once
    expect((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state })}`)).body.error).toMatch(/^E_KEY: this sign-in was used already/); // its state too, once traded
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
    // a changed character anywhere, the last one's spare bits included (another spelling of the same bytes)
    for (const bad of [`${swap(body, 5)}.${mac}`, `${body}.${swap(mac, 10)}`, `${body}.${swap(mac, 42)}`, `${swap(body, body.length - 1)}.${mac}`, other, "plain", ""])
      expect((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state: bad })}`)).body.error, bad).toMatch(/^E_KEY: this sign-in expired or isn't one this Worker started/);
    // ten minutes on, a sign-in under way is gone
    const late = new URL((await start(PAGE, await challengeOf(VERIFIER))).headers.get("location")!).searchParams.get("state")!;
    h.tick(SIGNIN_MS + 1);
    expect((await h.call("GET", `/auth/github/callback?${new URLSearchParams({ code: "good-code", state: late })}`)).status).toBe(400);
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
    expect([paired.status, paired.body.key]).toEqual([201, { id: "github:1001", login: "alice", label: "my agent" }]);
    expect((await pair("another-agent-key-0123456789abcdef", got.code)).body.error).toMatch(/^E_KEY: no such pairing code, or it expired \(ten minutes\) or was used/); // once
    expect((await pair(key, (await code()).code)).body.error).toMatch(/^E_INPUT: this key is added already/); // a key is added once
    expect((await h.call("GET", "/keys", { token: me })).body.keys).toEqual([{ hash, label: "my agent", created_at: "2026-10-19T12:00:00.000Z", revoked_at: null }]);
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
    expect((await h.call("GET", "/submissions", { key: "k", token: CHECKER })).body.error).toMatch(/^E_INPUT: send a contributor key or a token, not both/);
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

  it("refuses a contributor key under 32 characters before looking it up, as it does a weak token", async () => {
    const env = testEnv(), h = harness(env), weak = "k".repeat(31);
    seedKey(env, "github:1001", await sha256(weak));
    expect((await h.call("POST", "/submit", { key: weak, body: { kind: "clip", text: TEXT(1) } })).body.error).toMatch(/^E_KEY: a contributor key is 32 characters or more/);
    expect((await h.call("GET", "/submissions", { key: weak })).body.error).toMatch(/^E_KEY: a contributor key is 32 characters or more/);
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

  it("deploys as workerd runs it: an entry that exports its handler alone, and a date the pinned wrangler's workerd has", async () => {
    // workerd takes each named export of the entry as an entrypoint and won't start on one that isn't a handler, and
    // it won't run a compatibility date past its own build's: both passed every test here and failed `wrangler dev`.
    const dir = join(ROOT, "services/intake");
    const config = JSON.parse(readFileSync(join(dir, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "")) as { main: string; compatibility_date: string; d1_databases: { migrations_dir: string }[] };
    const entry = (await import(pathToFileURL(join(dir, config.main)).href)) as Record<string, unknown>;
    expect(Object.keys(entry)).toEqual(["default"]);
    expect(typeof (entry.default as { fetch?: unknown }).fetch).toBe("function");
    expect(existsSync(join(dir, config.d1_databases[0]!.migrations_dir, "0001_intake.sql"))).toBe(true);
    // wrangler 4.151.2's workerd runs dates up to 2026-10-26: raise this, the pin and the date together
    expect(readFileSync(join(ROOT, ".github/workflows/intake-deploy.yml"), "utf8").match(/wrangler@[\d.]+/g)).toEqual(["wrangler@4.151.2", "wrangler@4.151.2"]);
    expect(config.compatibility_date <= "2026-10-26", config.compatibility_date).toBe(true);
  });
});
