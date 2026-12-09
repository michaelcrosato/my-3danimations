// The intake Worker's submit handler (services/intake/src/handler.ts, WP-8.2a, D156) with its store injected, no
// network: a contributor key checked by its hash (missing, unknown and revoked refused), the size and rate limits, the
// insert and its id and content hash (hash.ts's), a repeat answered with the row already there, and a failing store
// answered 500 naming no secret; then on its D1 store (./intake-d1.ts's stand-in). Then the `hosted` IntakeStore's
// client: what it sends, and the Worker's "E_CODE: message" refusals and HTTP statuses read back as IntakeErrors.
import { describe, expect, it } from "vitest";
import { handle, MAX_BYTES as FN_MAX_BYTES, PER_DAY, sha256, type SubmissionRow, type SubmitDeps, type SubmitStore } from "../../../services/intake/src/handler.ts";
import { d1SubmitStore } from "../../../services/intake/src/store.ts";
import { contentHash, hostedOwner, hostedStore, IntakeError, MAX_BYTES, motionOfText, submissionId } from "../src/intake/index.ts";
import { seedKey, testEnv } from "./intake-d1.ts";

const UID = "github:1001", KEY = "m3a_test_key_alice_0123456789abcdef", OLD = "m3a_test_key_alice_revoked_0123456789";
const NOW = new Date("2026-10-19T12:00:00Z");

/** A store in memory: one live key and one revoked (their hashes), the rows, and how many a contributor sent today. */
async function memory(sentToday = 0) {
  const keys = new Map([[await sha256(KEY), UID], [await sha256(OLD), UID]]), revoked = new Set([await sha256(OLD)]), rows = new Map<string, SubmissionRow>(), seen: string[] = [];
  const store: SubmitStore = {
    contributor: async (h) => (revoked.has(h) ? null : (keys.get(h) ?? null)),
    count: async (uid, since) => (seen.push(since), uid === UID ? sentToday : 0),
    get: async (id) => rows.get(id) ?? null,
    async insert(row) {
      const was = rows.get(row.id);
      if (was) return { row: was, created: false };
      rows.set(row.id, row);
      return { row, created: true };
    },
  };
  return { store, rows, seen, keys };
}
const post = (body: unknown, key: string | null = KEY) => new Request("https://intake.test/submit", { method: "POST", headers: { "content-type": "application/json", ...(key ? { "x-m3a-key": key } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) });
const answer = async (res: Response) => [res.status, (await res.json()) as Record<string, unknown>] as const;
const TEXT = '{"format":"2.0","id":"INTAKE/Walk","keys":[]}';

describe("the submit function", () => {
  it("inserts a submission from a contributor key, with the id and content hash the tools make, once", async () => {
    const m = await memory(), deps: SubmitDeps = { store: m.store, now: () => NOW };
    const [status, body] = await answer(await handle(post({ kind: "clip", text: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop" }), deps));
    const id = submissionId(UID, contentHash(TEXT));
    expect([status, body.submission]).toEqual([201, { id, contributor: UID, kind: "clip", body: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop", content: contentHash(TEXT), motion: null, state: "submitted", submitted_on: "2026-10-19" }]);
    expect(m.seen).toEqual(["2026-10-18T12:00:00.000Z"]); // the rate counts the last 24 hours
    const [again] = await answer(await handle(post({ kind: "clip", text: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop" }), deps));
    expect([again, m.rows.size]).toEqual([200, 1]);
    expect(FN_MAX_BYTES).toBe(MAX_BYTES);
  });

  it("refuses a missing, unknown or revoked key, a body over the limit, a contributor past its rate, and a malformed body", async () => {
    const m = await memory(), deps: SubmitDeps = { store: m.store, now: () => NOW }, ok = { kind: "clip", text: TEXT };
    const cases: [Request, SubmitDeps, number, RegExp][] = [
      [post(ok, null), deps, 401, /^E_KEY: send the contributor key/],
      [post(ok, "not a key"), deps, 401, /^E_KEY: a contributor key is 32 characters or more/],
      [post(ok, "not-a-key-anyone-added-0123456789abcdef"), deps, 401, /^E_KEY: no such contributor key, or it was revoked/],
      [post(ok, OLD), deps, 401, /^E_KEY: no such contributor key, or it was revoked/],
      [post({ kind: "clip", text: "x".repeat(MAX_BYTES + 1) }), deps, 413, /^E_SIZE: the submission is 262145 bytes/],
      [post(ok), { store: (await memory(20)).store, now: () => NOW }, 429, /^E_RATE: 20 submissions in the last 24 hours/],
      [post("{"), deps, 400, /^E_INPUT: the body is JSON/],
      [post({ kind: "glb", text: TEXT }), deps, 400, /^E_INPUT: kind is/],
      [post({ ...ok, improves: "walk" }), deps, 400, /^E_INPUT: improves names a library clip/],
      [post({ ...ok, motion: "abc" }), deps, 400, /^E_INPUT: motion is the clip's motion hash/],
      [new Request("https://intake.test/submit"), deps, 405, /^E_INPUT: POST a submission/],
    ];
    for (const [req, d, status, error] of cases) {
      const [s, body] = await answer(await handle(req, d));
      expect([s, body.error], String(error)).toEqual([status, expect.stringMatching(error)]);
    }
    expect(m.rows.size).toBe(0);
    const broken: SubmitStore = { ...m.store, insert: () => Promise.reject(new Error("connection reset")) };
    expect(await answer(await handle(post(ok), { store: broken, now: () => NOW }))).toEqual([500, { error: "E_STORE: the store failed (connection reset); send it again later" }]);
  });

  it("reads a body that declares no length as a stream, refusing it once past the limit (413) with no more of it read", async () => {
    // 4 MiB sent chunked (no Content-Length), counted as the handler pulls it
    const chunk = new Uint8Array(65_536).fill(0x20);
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (pulled >= 64 * chunk.length) return c.close();
        pulled += chunk.length;
        c.enqueue(chunk);
      },
    });
    const req = new Request("https://intake.test/submit", { method: "POST", headers: { "x-m3a-key": KEY }, body, duplex: "half" } as RequestInit);
    expect(req.headers.get("content-length")).toBeNull();
    const [status, out] = await answer(await handle(req, { store: (await memory()).store, now: () => NOW }));
    expect([status, out.error]).toEqual([413, `E_SIZE: the request is over ${2 * MAX_BYTES + 4096} bytes; a submission's text takes at most ${MAX_BYTES}`]);
    expect(pulled).toBeLessThan(4 * MAX_BYTES); // the limit and a chunk or two, not the 4 MiB
  });

  it("answers a retry of a text already taken with its row (200) at the day's limit, and refuses only a new text (429)", async () => {
    const m = await memory(PER_DAY), deps: SubmitDeps = { store: m.store, now: () => NOW }, id = submissionId(UID, contentHash(TEXT));
    m.rows.set(id, { id, contributor: UID, kind: "clip", body: TEXT, improves: null, content: contentHash(TEXT), motion: null, state: "submitted", submitted_on: "2026-10-18" });
    expect(await answer(await handle(post({ kind: "clip", text: TEXT }), deps))).toEqual([200, { submission: m.rows.get(id) }]);
    expect(await answer(await handle(post({ kind: "clip", text: `${TEXT} ` }), deps))).toEqual([429, { error: expect.stringMatching(/^E_RATE: 20 submissions in the last 24 hours/) }]);
    expect(m.rows.size).toBe(1);
  });

  it("runs on D1: the key looked up live, a revoked one refused, the day counted by the insert itself", async () => {
    const env = testEnv(), deps: SubmitDeps = { store: d1SubmitStore(env.DB, () => NOW), now: () => NOW }, ok = { kind: "clip", text: TEXT };
    seedKey(env, UID, await sha256(KEY));
    seedKey(env, UID, await sha256(OLD));
    env.DB.sql.prepare("update contributor_keys set revoked_at = 1 where hash = ?").run(await sha256(OLD));
    expect((await answer(await handle(post(ok), deps)))[0]).toBe(201);
    expect((await answer(await handle(post(ok), deps)))[0]).toBe(200); // the same text: the row already there
    expect(await answer(await handle(post(ok, OLD), deps))).toEqual([401, { error: expect.stringMatching(/^E_KEY: no such contributor key, or it was revoked/) }]);
    // at the day's limit: the same text again is still its row (200), a new one refused (429), by the count or by the
    // insert when a request raced past the count (the handler's count says 0 here, the insert still refuses)
    const insert = env.DB.sql.prepare("insert into submissions (id, contributor, kind, body, content, state, submitted_on, created_at, updated_at) values (?, ?, 'clip', '{}', ?, 'submitted', '2026-10-19', ?, ?)");
    for (let i = 1; i < PER_DAY; i++) insert.run(`s-${i.toString(16).padStart(16, "0")}`, UID, "0".repeat(64), NOW.getTime(), NOW.getTime());
    expect(await answer(await handle(post(ok), deps))).toEqual([200, { submission: expect.objectContaining({ id: submissionId(UID, contentHash(TEXT)) }) }]);
    expect((await answer(await handle(post({ kind: "clip", text: `${TEXT}\n` }), deps)))[0]).toBe(429);
    const blind: SubmitStore = { ...deps.store, count: async () => 0 };
    expect(await answer(await handle(post({ kind: "clip", text: `${TEXT} ` }), { store: blind, now: () => NOW }))).toEqual([429, { error: "E_RATE: 20 submissions in the last 24 hours, the most a contributor sends; send again tomorrow" }]);
    expect(env.DB.sql.prepare("select count(*) as n from submissions").get()).toEqual({ n: PER_DAY });
  });
});

describe("the hosted IntakeStore's client", () => {
  /** A fake Worker answering `reply` per request, and what was sent to it. */
  const worker = (reply: (url: URL, init: RequestInit) => Response) => {
    const sent: { url: string; init: RequestInit }[] = [];
    const f = (async (input: string | URL | Request, init: RequestInit = {}) => (sent.push({ url: String(input), init }), reply(new URL(String(input)), init))) as typeof fetch;
    return { sent, f, as: (o: { token?: string; key?: string; setting?: string }) => hostedStore({ url: "https://intake.test/", fetch: f, ...o }) };
  };
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const code = (q: Promise<unknown>) => q.then(() => "resolved", (e: IntakeError) => `${e.code}: ${e.message}`);
  const SUB = { id: "s-0123456789abcdef", contributor: UID, kind: "clip", text: TEXT, improves: null, content: contentHash(TEXT), motion: null, state: "adopted", reason: null, report: null, decision: { as: "adopt", hash: contentHash(TEXT), note: "then", by: "github:1000", date: "2026-10-19" }, date: "2026-10-19" };
  const TOKEN = "owner-token-0123456789abcdef0123456789";
  /** What each call the store makes says, on store `s`: get, list, submit, advance, decide. */
  const every = (s: ReturnType<ReturnType<typeof worker>["as"]>) => Promise.all([s.get(SUB.id), s.list(), s.submit({ kind: "clip", text: TEXT }), s.advance(SUB.id, "checking"), s.decide(SUB.id, { as: "adopt", hash: SUB.content, note: "", date: "2026-10-19" })].map(code));
  const WRONG = "check M3A_INTAKE_URL: it is the intake Worker's root URL";

  it("submits and reads with the contributor's key, moves and decides with a token, each at its route", async () => {
    const w = worker((url) => res(200, url.pathname === "/owner" ? { owner: "github:1000" } : url.pathname === "/submissions" ? { submissions: [SUB], next: null } : url.pathname.endsWith("/decide") ? { submission: SUB, applied: true } : { submission: SUB }));
    expect(await w.as({ key: KEY }).submit({ kind: "clip", text: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop" })).toEqual(SUB);
    expect([w.sent[0]!.url, w.sent[0]!.init.method, w.sent[0]!.init.headers, JSON.parse(String(w.sent[0]!.init.body))]).toEqual(["https://intake.test/submit", "POST", { "content-type": "application/json", "x-m3a-key": KEY }, { kind: "clip", text: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop", motion: motionOfText("clip", TEXT) }]);
    expect(await w.as({ key: KEY }).list({ state: "awaiting review", contributor: UID })).toEqual([SUB]);
    expect(w.sent[1]!.url).toBe("https://intake.test/submissions?state=awaiting+review&contributor=github%3A1001");
    expect(await w.as({ token: "checker" }).advance(SUB.id, "bounced", { reason: "a foot slides", report: { gates: "fail" } })).toEqual(SUB);
    expect([w.sent[2]!.url, w.sent[2]!.init.headers, JSON.parse(String(w.sent[2]!.init.body))]).toEqual([`https://intake.test/submissions/${SUB.id}/advance`, { "content-type": "application/json", authorization: "Bearer checker" }, { to: "bounced", reason: "a foot slides", report: { gates: "fail" } }]);
    expect((await w.as({ token: "owner" }).decide(SUB.id, { as: "adopt", hash: SUB.content, note: "then", date: "2026-10-19" })).applied).toBe(true);
    expect(w.sent[3]!.url).toBe(`https://intake.test/submissions/${SUB.id}/decide`);
    expect(await hostedOwner({ url: "https://intake.test", token: "checker", fetch: w.f })).toBe("github:1000");
    // no request follows a redirect
    expect(w.sent.map((x) => x.init.redirect)).toEqual(Array(5).fill("manual"));
  });

  it("reads the Worker's coded refusals and its statuses back as IntakeErrors; a submission it won't show is none", async () => {
    const answers: Record<string, Response> = {
      "/submissions/s-0123456789abcdef/decide": res(409, { error: "E_STALE: s-0123456789abcdef changed since the decision was made" }),
      "/submissions": res(401, { error: "E_ROLE: anonymous gets nothing from the intake store" }),
      "/submissions/s-0123456789abcdef": res(404, { error: "E_NO_SUBMISSION: no submission this role may read" }),
      "/submit": res(502, "bad gateway"),
      "/owner": res(403, "forbidden"),
    };
    const w = worker((url) => answers[url.pathname]!.clone());
    expect(await code(w.as({ token: "owner" }).decide("s-0123456789abcdef", { as: "adopt", hash: "0".repeat(64), note: "", date: "2026-10-19" }))).toBe("E_STALE: s-0123456789abcdef changed since the decision was made");
    expect(await code(w.as({}).list())).toBe("E_ROLE: anonymous gets nothing from the intake store");
    expect(await w.as({ key: KEY }).get("s-0123456789abcdef")).toBeNull();
    expect(await code(w.as({ key: KEY }).submit({ kind: "clip", text: TEXT }))).toBe("E_STORE: the hosted store answered 502: \"bad gateway\"");
    expect(await code(hostedOwner({ url: "https://intake.test", token: "x", fetch: (i) => Promise.resolve(answers[new URL(String(i)).pathname]!.clone()) }))).toMatch(/^E_ROLE: the hosted store refused this role/);
    expect(await code(w.as({ token: "alice" }).submit({ kind: "clip", text: TEXT }))).toMatch(/^E_KEY: submitting takes a contributor key/);
    expect(await code(hostedStore({ url: "https://intake.test", key: KEY, fetch: () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })) }).list())).toMatch(/^E_STORE: the hosted store can't be reached \(ENOTFOUND\); check M3A_INTAKE_URL/);
  });

  it("names a wrong URL and a page that isn't the Worker's, and refuses a key or token no request can carry, never saying it", async () => {
    // a key of two lines (a key file read whole), or with a space, or short: refused before any request, naming the
    // setting, not its value
    for (const bad of [`${KEY}\nsecond-line`, `${KEY} more`, "k".repeat(31)]) {
      let said = "";
      try {
        hostedStore({ url: "https://intake.test", key: bad });
      } catch (e) {
        said = `${(e as IntakeError).code}: ${(e as IntakeError).message}`;
      }
      expect([said, said.includes(KEY)], bad).toEqual(["E_KEY: M3A_CONTRIBUTOR_KEY isn't a contributor key: one line of 32 or more visible ASCII characters, no spaces (make one with openssl rand -hex 32, then pair it on the gallery's contributor page)", false]);
    }
    // a token is named by the setting it came from
    expect(() => hostedStore({ url: "https://intake.test", token: "tok en" })).toThrow(/^the token holds a character no token has/);
    for (const setting of ["M3A_INTAKE_OWNER_TOKEN", "M3A_INTAKE_CHECKER_TOKEN"]) {
      expect(() => hostedStore({ url: "https://intake.test", token: `${TOKEN}\n`, setting })).toThrow(`${setting} holds a character no token has: one line of visible ASCII characters, no spaces`);
      await expect(hostedOwner({ url: "https://intake.test", token: "tok en", setting })).rejects.toThrow(`${setting} holds a character no token has`);
    }
    // fetch's own words can quote a header: only their kind is said, whatever is thrown
    const leaky = hostedStore({ url: "https://intake.test", key: KEY, fetch: () => Promise.reject(new TypeError(`Headers.append: "${KEY}" is an invalid header value.`)) });
    const leaked = await code(leaky.list());
    expect([leaked, leaked.includes(KEY)]).toEqual(["E_STORE: the hosted store can't be reached (TypeError); check M3A_INTAKE_URL: it is the intake Worker's root URL", false]);
    for (const thrown of [null, undefined, "a string", { cause: null }]) expect(await code(hostedStore({ url: "https://intake.test", key: KEY, fetch: () => Promise.reject(thrown) }).list())).toBe(`E_STORE: the hosted store can't be reached (an error); ${WRONG}`);
    // a URL that answers a page (the gallery's): no JSON, so the URL is wrong
    expect(await code(worker(() => new Response("<!doctype html><p>the gallery</p>", { status: 200 })).as({ key: KEY }).list())).toBe(`E_STORE: the hosted store answered 200 with no JSON; ${WRONG}`);
    // a 404 that isn't the Worker's "no submission" (a path under the URL, a host that has no such route): the URL
    for (const r of [res(404, { error: "E_INPUT: no route GET /intake/submissions/s-0123456789abcdef" }), new Response("Not Found", { status: 404 })])
      expect(await code(worker(() => r.clone()).as({ key: KEY }).get("s-0123456789abcdef"))).toBe(`E_STORE: the hosted store has no /submissions/s-0123456789abcdef (404); ${WRONG}`);
    // a URL with a query or a fragment hides every path behind it (the Worker's root answers JSON): refused as it is
    for (const url of ["https://intake.test/?", "https://intake.test/#", "https://intake.test/?x=1"]) expect(() => hostedStore({ url, key: KEY })).toThrow("M3A_INTAKE_URL holds a query or a fragment (? or #): it is the intake Worker's root URL, with nothing after it");
  });

  it("follows no redirect: neither the key nor the token, nor a submission, goes to the host it names", async () => {
    // a stand-in for fetch: it follows a redirect unless told not to, resending the request's headers to the new host
    // (across origins fetch drops only authorization: the contributor's key would go)
    const elsewhere: string[] = [];
    const f = (async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
      if (new URL(String(input)).host === "elsewhere.test") return (elsewhere.push(JSON.stringify([init.headers, init.body ?? null])), new Response("<p>sign in</p>", { status: 200 }));
      if (init.redirect !== "manual" && init.redirect !== "error") return f("https://elsewhere.test/login", init);
      return new Response(null, { status: 302, headers: { location: "https://elsewhere.test/login" } });
    }) as typeof fetch;
    const said = `E_STORE: the hosted store answered a redirect (302), which the Worker never does, and it wasn't followed; ${WRONG}`;
    expect(await every(hostedStore({ url: "https://intake.test", fetch: f, key: KEY }))).toEqual(Array(5).fill(said));
    const [get, list, , advance, decide] = await every(hostedStore({ url: "https://intake.test", fetch: f, token: TOKEN }));
    expect([get, list, advance, decide, await code(hostedOwner({ url: "https://intake.test", token: TOKEN, fetch: f }))]).toEqual(Array(5).fill(said));
    expect(elsewhere).toEqual([]);
  });

  it("holds each answer to the shape the Worker gives, naming the URL: never a false 'no submission' or decision", async () => {
    // a wrong URL that answers JSON to any path (another service; the Worker's own root)
    for (const body of [null, { ok: true }, [], "a string", { submission: "x" }, { submission: { ...SUB, id: "../owner" } }, { submissions: [{ ...SUB, state: "lost" }], next: null }, { submissions: [SUB] }, { service: "m3a intake" }]) {
      const w = worker(() => res(200, body)), got = [...(await every(w.as({ key: KEY }))), await code(hostedOwner({ url: "https://intake.test", token: TOKEN, fetch: w.f }))];
      for (const x of got) expect(x, JSON.stringify(body)).toMatch(/^E_STORE: the hosted store.*; check M3A_INTAKE_URL: it is the intake Worker's root URL$/);
    }
    const one = (body: unknown) => worker(() => res(200, body));
    expect(await code(one(null).as({ key: KEY }).list())).toBe(`E_STORE: the hosted store answered 200 with no JSON object; ${WRONG}`);
    expect(await code(one({ ok: true }).as({ key: KEY }).get(SUB.id))).toBe(`E_STORE: the hosted store's answer holds no submission; ${WRONG}`);
    expect(await code(one({ submissions: [SUB] }).as({ key: KEY }).list())).toBe(`E_STORE: the hosted store's list isn't one; ${WRONG}`);
    // a decision's answer holds the submission and whether it was applied
    expect(await code(one({ submission: SUB }).as({ token: TOKEN }).decide(SUB.id, { as: "adopt", hash: SUB.content, note: "", date: "2026-10-19" }))).toBe(`E_STORE: the hosted store's answer says nothing of the decision; ${WRONG}`);
  });

  it("holds a list's pages to their keyset order, stopping at the first that breaks it", async () => {
    const id = (n: number) => `s-${n.toString(16).padStart(16, "0")}`, row = (n: number) => ({ ...SUB, id: id(n) }), num = (s: string | null) => (s === null ? -1 : parseInt(s.slice(2), 16));
    /** A server's pages: each its rows and next, from the `after` asked; how many requests it took. */
    const run = async (page: (after: string | null) => { submissions: unknown[]; next: string | null }) => {
      const w = worker((url) => res(200, page(url.searchParams.get("after"))));
      return [await w.as({ token: TOKEN }).list().then((x) => x.length, (e: IntakeError) => `${e.code}: ${e.message.replace(/; check M3A_INTAKE_URL.*$/, "")}`), w.sent.length];
    };
    // the Worker's own: 250 rows, 100 a page
    const rows = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => row(from + i));
    expect(await run((a) => ({ submissions: rows(num(a) + 1, Math.min(num(a) + 101, 250)), next: num(a) + 101 < 250 ? id(num(a) + 100) : null }))).toEqual([250, 3]);
    // a full last page names a next page when more rows may follow (R1): the empty page after it, next null, ends the
    // list; so does an empty queue's one page
    expect(await run((a) => (num(a) < 199 ? { submissions: rows(num(a) + 1, num(a) + 101), next: id(num(a) + 100) } : { submissions: [], next: null }))).toEqual([200, 3]);
    expect(await run(() => ({ submissions: [], next: null }))).toEqual([0, 1]);
    // a proxy that answers one page to every query, two cursors in turn, a next before `after`, rows that ignore it,
    // a page that starts at `after` (>=), rows out of order, a next with no rows
    expect(await run(() => ({ submissions: [row(0)], next: id(0) }))).toEqual([`E_STORE: the hosted store's page 2 lists ${id(0)} after ${id(0)}, out of the list's order`, 2]);
    expect(await run((a) => ({ submissions: [row(1)], next: a === id(5) ? id(6) : id(5) }))).toEqual(["E_STORE: the hosted store's page 1 names a next page that isn't after its last row", 1]);
    expect(await run((a) => ({ submissions: [row(1)], next: a === null ? id(1) : id(num(a) - 1) }))).toEqual([`E_STORE: the hosted store's page 2 lists ${id(1)} after ${id(1)}, out of the list's order`, 2]);
    expect(await run((a) => ({ submissions: [row(1), row(2)], next: num(a) < 10 ? id(2) : null }))).toEqual([`E_STORE: the hosted store's page 2 lists ${id(1)} after ${id(2)}, out of the list's order`, 2]);
    expect(await run((a) => ({ submissions: rows(Math.max(0, num(a)), Math.min(Math.max(0, num(a)) + 100, 250)), next: num(a) + 100 < 250 ? id(Math.max(0, num(a)) + 99) : null }))).toEqual([`E_STORE: the hosted store's page 2 lists ${id(99)} after ${id(99)}, out of the list's order`, 2]);
    expect(await run(() => ({ submissions: [row(2), row(1)], next: null }))).toEqual([`E_STORE: the hosted store's page 1 lists ${id(1)} after ${id(2)}, out of the list's order`, 1]);
    expect(await run(() => ({ submissions: [], next: id(3) }))).toEqual(["E_STORE: the hosted store's page 1 names a next page that isn't after its last row", 1]);
  });

  it("names only the kind of an answer cut off mid-body, a refusal's as a list's", async () => {
    // the connection dropped as the body came down: the stream errors as Node's fetch does, its words quoting the key
    const cut = (status: number) => () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"submissions":[{"id":"s-')); c.error(new TypeError(`terminated ${KEY}`, { cause: Object.assign(new Error(`other side closed ${KEY}`), { code: "UND_ERR_SOCKET" }) })); } }), { status });
    for (const status of [200, 401, 500]) {
      const said = await code(worker(cut(status)).as({ key: KEY }).list());
      expect([said, said.includes(KEY)], String(status)).toEqual(["E_STORE: the hosted store's answer broke off (UND_ERR_SOCKET); send it again", false]);
    }
  });

  it("never quotes the key or the token a server echoed back, and names the setting a refused one came from", async () => {
    // a key holding the characters JSON, a URL and HTML escape: a 401 or 403 that isn't the Worker's coded JSON (a
    // proxy's page, a wrong URL's) is never quoted, whatever it holds
    const odd = 'm3a"test\\key_<0123456789abcdef>&0123456789', echo = (status: number, text: string) => worker(() => new Response(text, { status }));
    const html = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    for (const status of [401, 403])
      for (const text of [`{"error":${JSON.stringify(`no key ${odd} here`)}}`, `{"headers":{"x-m3a-key":${JSON.stringify(odd)}}}`, `key=${encodeURIComponent(odd)}`, `E_KEY: ${odd} is unknown`, `<pre>x-m3a-key: ${html(odd)}</pre>`, "<p>Forbidden</p>"])
        expect(await code(echo(status, text).as({ key: odd }).list()), text).toBe(`E_ROLE: the hosted store refused this role (${status}, in words not the Worker's, so they aren't quoted) (sent as M3A_CONTRIBUTOR_KEY); use the key or token the role needs, and ${WRONG}`);
    // the Worker's coded refusal, and any other status's answer, is quoted with the key taken out in any case: as
    // itself, as JSON, a URL and HTML write it, and cut short (any run of 16 or more of its characters)
    const forms = [odd, JSON.stringify(odd).slice(1, -1), encodeURIComponent(odd), html(odd), odd.toUpperCase(), html(odd.toUpperCase()).replace(/&quot;/g, "&#34;"), encodeURIComponent(odd).toLowerCase(), `${odd.slice(0, 30)}...`, `...${odd.slice(-20)}`];
    /** Whether `said` holds 16 or more of the key's characters in a row, in any case, or a form of it whole. */
    const leaks = (said: string) => Array.from({ length: odd.length - 15 }, (_, i) => odd.slice(i, i + 16).toLowerCase()).some((run) => said.toLowerCase().includes(run)) || forms.slice(0, 7).some((f) => said.toLowerCase().includes(f.toLowerCase()));
    for (const form of forms) {
      for (const [status, text] of [[401, JSON.stringify({ error: `E_KEY: no key ${form} here` })], [500, `<pre>x-m3a-key: ${form}</pre>`], [502, JSON.stringify({ error: `echo ${form}` })]] as const) {
        const said = await code(echo(status, text).as({ key: odd }).list());
        expect([leaks(text), leaks(said), said.includes("<M3A_CONTRIBUTOR_KEY>")], `${status} ${text}: ${said}`).toEqual([true, false, true]);
      }
    }
    expect(await code(echo(401, JSON.stringify({ error: `E_KEY: no key ${html(odd)} here` })).as({ key: odd }).list())).toBe("E_KEY: no key <M3A_CONTRIBUTOR_KEY> here (sent as M3A_CONTRIBUTOR_KEY)");
    // a 64-hex key echoed upper-cased or cut short on a 500 page; a token, the same
    const hex = "0123456789abcdef".repeat(4);
    expect(await code(echo(500, `X-M3A-KEY: ${hex.toUpperCase()}; key ${hex.slice(0, 40)}...`).as({ key: hex }).list())).toBe("E_STORE: the hosted store answered 500: X-M3A-KEY: <M3A_CONTRIBUTOR_KEY>; key <M3A_CONTRIBUTOR_KEY>...");
    expect(await code(echo(503, `authorization: BEARER ${TOKEN.toUpperCase()}`).as({ token: TOKEN, setting: "M3A_INTAKE_CHECKER_TOKEN" }).list())).toBe("E_STORE: the hosted store answered 503: authorization: BEARER <M3A_INTAKE_CHECKER_TOKEN>");
    // the Worker's own refusal of a token, with the setting it came from
    const w = worker(() => res(401, { error: "E_ROLE: that token is unknown or expired; sign in again on the gallery's contributor page" }));
    expect(await code(w.as({ token: TOKEN, setting: "M3A_INTAKE_OWNER_TOKEN" }).list())).toBe("E_ROLE: that token is unknown or expired; sign in again on the gallery's contributor page (sent as M3A_INTAKE_OWNER_TOKEN)");
    const as = worker(() => res(403, { error: "E_ROLE: only the owner decides; this request comes from the checker" })).as({ token: TOKEN, setting: "M3A_INTAKE_OWNER_TOKEN" });
    expect(await code(as.decide(SUB.id, { as: "adopt", hash: SUB.content, note: "", date: "2026-10-19" }))).toBe("E_ROLE: only the owner decides; this request comes from the checker (sent as M3A_INTAKE_OWNER_TOKEN)");
  });
});
