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
    return { sent, as: (o: { token?: string; key?: string }) => hostedStore({ url: "https://intake.test/", fetch: f, ...o }) };
  };
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const SUB = { id: "s-0123456789abcdef", contributor: UID, kind: "clip", text: TEXT, improves: null, content: contentHash(TEXT), motion: null, state: "adopted", reason: null, report: null, decision: { as: "adopt", hash: contentHash(TEXT), note: "then", by: "github:1000", date: "2026-10-19" }, date: "2026-10-19" };

  it("submits and reads with the contributor's key, moves and decides with a token, each at its route", async () => {
    const w = worker((url) => res(200, url.pathname === "/owner" ? { owner: "github:1000" } : url.pathname === "/submissions" ? { submissions: [SUB] } : url.pathname.endsWith("/decide") ? { submission: SUB, applied: true } : { submission: SUB }));
    expect(await w.as({ key: KEY }).submit({ kind: "clip", text: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop" })).toEqual(SUB);
    expect([w.sent[0]!.url, w.sent[0]!.init.method, w.sent[0]!.init.headers, JSON.parse(String(w.sent[0]!.init.body))]).toEqual(["https://intake.test/submit", "POST", { "content-type": "application/json", "x-m3a-key": KEY }, { kind: "clip", text: TEXT, improves: "QUATERNIUS_3D2DGE/Walk_Loop", motion: motionOfText("clip", TEXT) }]);
    expect(await w.as({ key: KEY }).list({ state: "awaiting review", contributor: UID })).toEqual([SUB]);
    expect(w.sent[1]!.url).toBe("https://intake.test/submissions?state=awaiting+review&contributor=github%3A1001");
    expect(await w.as({ token: "checker" }).advance(SUB.id, "bounced", { reason: "a foot slides", report: { gates: "fail" } })).toEqual(SUB);
    expect([w.sent[2]!.url, w.sent[2]!.init.headers, JSON.parse(String(w.sent[2]!.init.body))]).toEqual([`https://intake.test/submissions/${SUB.id}/advance`, { "content-type": "application/json", authorization: "Bearer checker" }, { to: "bounced", reason: "a foot slides", report: { gates: "fail" } }]);
    expect((await w.as({ token: "owner" }).decide(SUB.id, { as: "adopt", hash: SUB.content, note: "then", date: "2026-10-19" })).applied).toBe(true);
    expect(w.sent[3]!.url).toBe(`https://intake.test/submissions/${SUB.id}/decide`);
    expect(await hostedOwner({ url: "https://intake.test", token: "checker", fetch: (i, init) => (w.sent.push({ url: String(i), init: init ?? {} }), Promise.resolve(res(200, { owner: "github:1000" }))) })).toBe("github:1000");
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
    const code = (q: Promise<unknown>) => q.then(() => "resolved", (e: IntakeError) => `${e.code}: ${e.message}`);
    expect(await code(w.as({ token: "owner" }).decide("s-0123456789abcdef", { as: "adopt", hash: "0".repeat(64), note: "", date: "2026-10-19" }))).toBe("E_STALE: s-0123456789abcdef changed since the decision was made");
    expect(await code(w.as({}).list())).toBe("E_ROLE: anonymous gets nothing from the intake store");
    expect(await w.as({ key: KEY }).get("s-0123456789abcdef")).toBeNull();
    expect(await code(w.as({ key: KEY }).submit({ kind: "clip", text: TEXT }))).toBe("E_STORE: the hosted store answered 502: \"bad gateway\"");
    expect(await code(hostedOwner({ url: "https://intake.test", token: "x", fetch: (i) => Promise.resolve(answers[new URL(String(i)).pathname]!.clone()) }))).toMatch(/^E_ROLE: the hosted store refused this role/);
    expect(await code(w.as({ token: "alice" }).submit({ kind: "clip", text: TEXT }))).toMatch(/^E_KEY: submitting takes a contributor key/);
    expect(await code(hostedStore({ url: "https://intake.test", key: KEY, fetch: () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } })) }).list())).toMatch(/^E_STORE: the hosted store can't be reached \(ENOTFOUND\); check M3A_INTAKE_URL/);
  });

  it("names a wrong URL and a page that isn't the Worker's, and refuses a key no header carries, never saying the key", async () => {
    const code = (q: Promise<unknown>) => q.then(() => "resolved", (e: IntakeError) => `${e.code}: ${e.message}`);
    // a key of two lines (a key file read whole): refused before any request, naming the setting, not its value
    const twoLines = `${KEY}\nsecond-line`;
    let said = "";
    try {
      hostedStore({ url: "https://intake.test", key: twoLines });
    } catch (e) {
      said = `${(e as IntakeError).code}: ${(e as IntakeError).message}`;
    }
    expect([said, said.includes(KEY)]).toEqual(["E_KEY: the contributor key (M3A_CONTRIBUTOR_KEY) holds a character no header carries: one line, no spaces", false]);
    expect(() => hostedStore({ url: "https://intake.test", token: "tok en" })).toThrow(/^the token holds a character no header carries/);
    // fetch's own words can quote a header: only their kind is said
    const leaky = hostedStore({ url: "https://intake.test", key: KEY, fetch: () => Promise.reject(new TypeError(`Headers.append: "${KEY}" is an invalid header value.`)) });
    const leaked = await code(leaky.list());
    expect([leaked, leaked.includes(KEY)]).toEqual(["E_STORE: the hosted store can't be reached (TypeError); check M3A_INTAKE_URL: it is the intake Worker's root URL", false]);
    // a URL that answers a page (the gallery's, a sign-in page a redirect led to): no JSON, so the URL is wrong
    expect(await code(worker(() => new Response("<!doctype html><p>the gallery</p>", { status: 200 })).as({ key: KEY }).list())).toBe("E_STORE: the hosted store answered 200 with no JSON; check M3A_INTAKE_URL: it is the intake Worker's root URL");
    // a 404 that isn't the Worker's "no submission" (a path under the URL, a host that has no such route): the URL
    for (const r of [res(404, { error: "E_INPUT: no route GET /intake/submissions/s-0123456789abcdef" }), new Response("Not Found", { status: 404 })])
      expect(await code(worker(() => r.clone()).as({ key: KEY }).get("s-0123456789abcdef"))).toBe("E_STORE: the hosted store has no /submissions/s-0123456789abcdef (404); check M3A_INTAKE_URL: it is the intake Worker's root URL");
  });
});
