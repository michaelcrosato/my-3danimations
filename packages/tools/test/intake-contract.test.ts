// The intake store's contract suite (PLAN.md §5.9, WP-8.2a): one set of cases every IntakeStore backend must pass,
// over a store opened once per role (anonymous, two contributors, one whose name claims the owner's, the checker and
// the owner). It runs on the `local` backend, on files under a scratch .cache/intake/ (atomic writes, the lock), and
// on `hosted`, the intake Worker (services/intake/src/worker.ts, D156) in this process on a stand-in for D1 over
// node:sqlite (./intake-d1.ts) with the schema's migrations applied. On the deployed Worker it is a deferred proof
// (G9, once O8's Worker is deployed): set M3A_INTAKE_HOSTED to its JSON ({ url, checker, owner, a, b, impostor }: the
// checker's and owner's tokens, each contributor a { key, id }) in Actions and it runs there, again on every run: its
// texts carry the run's nonce (GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT, else the clock), since a text sent again is the
// submission already there, decided or bounced by the run before. `agent` submits with `a`'s contributor key alone,
// as an agent does (§5.9); on the hosted store every contributor is its key. Last, what the runbook
// (services/intake/README.md) says of the Worker's doors is held to the Worker in this process.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serialize, type Clip } from "@m3a/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentHash, hostedStore, IntakeError, localStore, MAX_BYTES, motionHash, submissionId, type IntakeStore } from "../src/intake/index.ts";
import { intakeFiles } from "../src/node/intake.ts";
import { CHECKER, OWNER, seedKey, testEnv, workerFetch } from "./intake-d1.ts";
import { KEY_IS, sha256 } from "../../../services/intake/src/handler.ts";
import { challengeOf } from "../../../services/intake/src/signin.ts";

/** One backend's stores, a role each, over one store; `a` and `b` are the contributors' identities. */
interface Stores {
  anon: IntakeStore;
  a: IntakeStore;
  b: IntakeStore;
  impostor: IntakeStore;
  /** What an agent holds: `a`'s contributor key and no token (on local, `a` itself). */
  agent: IntakeStore;
  checker: IntakeStore;
  owner: IntakeStore;
  ids: { a: string; b: string };
}

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** The local backend: every role's store over one fresh directory. */
function local(): Stores {
  const dir = mkdtempSync(join(tmpdir(), "m3a-intake-")), files = intakeFiles(dir), today = () => "2026-10-19";
  dirs.push(dir);
  const as = (role: "anon" | "contributor" | "checker" | "owner", id?: string) => localStore({ files, role, ...(id ? { id } : {}), today });
  return { anon: as("anon"), a: as("contributor", "alice"), b: as("contributor", "bob"), impostor: as("contributor", "owner"), agent: as("contributor", "alice"), checker: as("checker"), owner: as("owner"), ids: { a: "alice", b: "bob" } };
}

/** The hosted backend in this process: the Worker on a fresh stand-in D1, its contributors' keys added for alice
 *  (github:1001), bob (github:1002) and one whose GitHub login claims the owner's (github:1003). */
async function worker(): Promise<Stores> {
  const env = testEnv(), f = workerFetch(env, () => new Date("2026-10-19T12:00:00Z")), url = "https://intake.test";
  const keys = { a: "key-alice-0123456789abcdef0123456789", b: "key-bob-0123456789abcdef0123456789", impostor: "key-owner-0123456789abcdef0123456789" };
  for (const [k, uid] of [[keys.a, "github:1001"], [keys.b, "github:1002"], [keys.impostor, "github:1003"]] as const) seedKey(env, uid, await sha256(k));
  const as = (o: { key?: string; token?: string } = {}) => hostedStore({ url, fetch: f, ...o });
  return { anon: as(), a: as({ key: keys.a }), b: as({ key: keys.b }), impostor: as({ key: keys.impostor }), agent: as({ key: keys.a }), checker: as({ token: CHECKER }), owner: as({ token: OWNER }), ids: { a: "github:1001", b: "github:1002" } };
}

/** The deployed hosted backend from M3A_INTAKE_HOSTED, or null (the deferred proof). */
function deployed(): (() => Stores) | null {
  const env = process.env.M3A_INTAKE_HOSTED;
  if (!env) return null;
  type C = { key: string; id: string };
  const c = JSON.parse(env) as { url: string; checker: string; owner: string; a: C; b: C; impostor: C };
  const as = (o: { key?: string; token?: string } = {}) => hostedStore({ url: c.url, ...o });
  return () => ({ anon: as(), a: as({ key: c.a.key }), b: as({ key: c.b.key }), impostor: as({ key: c.impostor.key }), agent: as({ key: c.a.key }), checker: as({ token: c.checker }), owner: as({ token: c.owner }), ids: { a: c.a.id, b: c.b.id } });
}

/** A library clip's text with its description `tag`ged, so each case sends new text of the same motion; on the hosted
 *  store with the run's nonce too, so each run sends new text. */
const WALK = JSON.parse(readFileSync(join(import.meta.dirname, "../../../library/sets/QUATERNIUS_3D2DGE/Walk_Loop.json"), "utf8")) as Clip;
const NONCE = process.env.M3A_INTAKE_HOSTED ? ` ${process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_RUN_ID}.${process.env.GITHUB_RUN_ATTEMPT ?? 1}` : Date.now()}` : "";
const clipText = (tag: string): string => serialize({ ...WALK, desc: `walks (${tag}${NONCE})` });
const refusal = async (p: Promise<unknown>): Promise<string> => p.then(() => "resolved", (e: unknown) => (e instanceof IntakeError ? e.code : `not an IntakeError: ${String(e)}`));

/** The contract on the stores `open` makes; `live` for a deployed Worker, whose adopt bot takes any adoption the owner
 *  records: there the owner's decision is an archive, and the one adoption the contract needs (the adopt bot's return
 *  of it) is returned at once and archived, so the bot sees it only if it lists adoptions in that instant or the run
 *  stops there (services/intake/README.md, step 6, says what then happens). Every case runs there too: G9's proof is
 *  the whole contract on the deployed Worker. */
function contract(name: string, open: () => Stores | Promise<Stores>, live = false): void {
  describe(`the intake store's contract on ${name}`, () => {
    let s!: Stores;
    const date = "2026-10-19";
    beforeAll(async () => {
      s = await open();
    });
    /** A submission of `a`'s, moved by the checker to awaiting review. */
    const queued = async (tag: string) => {
      const x = await s.a.submit({ kind: "clip", text: clipText(tag) });
      await s.checker.advance(x.id, "checking");
      return s.checker.advance(x.id, "awaiting review", { report: { gates: "pass" } });
    };

    it("starts a submission submitted, with its content and motion hashes and an id from its contributor and content; the same text again is the same one", async () => {
      const text = clipText("first"), x = await s.a.submit({ kind: "clip", text, improves: "QUATERNIUS_3D2DGE/Walk_Loop" });
      expect(x).toMatchObject({ state: "submitted", content: contentHash(text), motion: motionHash(JSON.parse(text) as Clip), improves: "QUATERNIUS_3D2DGE/Walk_Loop", contributor: s.ids.a, decision: null });
      expect(x.id).toBe(submissionId(s.ids.a, x.content));
      expect((await s.a.submit({ kind: "clip", text, improves: "QUATERNIUS_3D2DGE/Walk_Loop" })).id).toBe(x.id);
      expect((await s.owner.list()).filter((y) => y.id === x.id)).toHaveLength(1);
    });

    it("takes an agent's submission on its contributor key alone, as its contributor's", async () => {
      const x = await s.agent.submit({ kind: "clip", text: clipText("an agent's") });
      expect([x.state, x.contributor]).toEqual(["submitted", s.ids.a]);
      expect((await s.a.get(x.id))?.id).toBe(x.id);
    });

    it("gives anonymous nothing", async () => {
      const x = await s.a.submit({ kind: "clip", text: clipText("anon") });
      for (const p of [s.anon.get(x.id), s.anon.list(), s.anon.advance(x.id, "checking"), s.anon.decide(x.id, { as: "adopt", hash: x.content, note: "", date })]) expect(await refusal(p)).toBe("E_ROLE");
      expect(["E_ROLE", "E_KEY"]).toContain(await refusal(s.anon.submit({ kind: "clip", text: clipText("anon 2") })));
    });

    it("lets a contributor read only its own rows", async () => {
      const mine = await s.a.submit({ kind: "clip", text: clipText("a's") }), theirs = await s.b.submit({ kind: "clip", text: clipText("b's") });
      expect([await s.a.get(theirs.id), (await s.b.get(theirs.id))?.id, (await s.a.get(mine.id))?.id]).toEqual([null, theirs.id, mine.id]);
      expect((await s.a.list()).every((x) => x.contributor === s.ids.a)).toBe(true);
      expect((await s.b.list()).map((x) => x.id)).not.toContain(mine.id);
      expect((await s.a.list({ contributor: s.ids.b })).length).toBe(0);
    });

    it("refuses a submission over the size limit, and a malformed one", async () => {
      expect(await refusal(s.a.submit({ kind: "clip", text: `{"desc":"${"x".repeat(MAX_BYTES)}"}` }))).toBe("E_SIZE");
      expect(await refusal(s.a.submit({ kind: "clip", text: clipText("bad"), improves: "walk loop" }))).toBe("E_INPUT");
    });

    it("lets only the checker move states, up to awaiting review, a bounce with its reason", async () => {
      const x = await s.a.submit({ kind: "clip", text: clipText("moves") });
      for (const who of [s.a, s.owner, s.impostor]) expect(await refusal(who.advance(x.id, "checking"))).toBe("E_ROLE");
      expect(await refusal(s.checker.advance(x.id, "awaiting review"))).toBe("E_STATE"); // checked first
      expect((await s.checker.advance(x.id, "checking")).state).toBe("checking");
      expect(await refusal(s.checker.advance(x.id, "adopted"))).toBe("E_STATE");
      expect(await refusal(s.checker.advance(x.id, "bounced"))).toBe("E_INPUT"); // a bounce says why
      expect((await s.checker.advance(x.id, "bounced", { reason: "a foot slides 4 cm" })).state).toBe("bounced");
      expect(await s.a.get(x.id)).toMatchObject({ state: "bounced", reason: "a foot slides 4 cm" });
      expect(await refusal(s.checker.advance(x.id, "checking"))).toBe("E_STATE"); // a bounced one is sent again, as a new one
    });

    it("lets only the owner decide, on the hash the decision was made on, once", async () => {
      const as = live ? ("archive" as const) : ("adopt" as const), x = await queued("decide"), d = { as, hash: x.content, note: "clean contacts", date };
      for (const who of [s.a, s.checker, s.impostor]) expect(await refusal(who.decide(x.id, d))).toBe("E_ROLE");
      expect(await refusal(s.owner.decide(x.id, { ...d, hash: contentHash("another text") }))).toBe("E_STALE");
      expect((await s.owner.get(x.id))!.state).toBe("awaiting review");
      const first = await s.owner.decide(x.id, d);
      const state = live ? "archived" : "adopted";
      expect([first.applied, first.submission.state, first.submission.decision]).toMatchObject([true, state, { as, hash: x.content, note: "clean contacts", date }]);
      expect((await s.owner.decide(x.id, d)).applied).toBe(false);
      expect(await refusal(s.owner.decide(x.id, { ...d, as: "reject" }))).toBe("E_STATE");
      expect(await s.a.get(x.id)).toMatchObject({ state, decision: { as, note: "clean contacts" } });
    });

    it("keeps an archived or rejected submission's motion hash, so a resubmitted motion is recognized", async () => {
      const x = await queued("archived");
      await s.owner.decide(x.id, { as: "archive", hash: x.content, note: "", date });
      const again = await s.b.submit({ kind: "clip", text: clipText("archived, sent again") });
      expect(again.motion).toBe(x.motion);
      expect((await s.owner.list({ motion: x.motion! })).map((y) => [y.id, y.state])).toEqual(expect.arrayContaining([[x.id, "archived"], [again.id, "submitted"]]));
    });

    it("lets the adopt bot return an adoption whose gates failed to awaiting review, with the reason", async () => {
      const x = await queued("returned");
      await s.owner.decide(x.id, { as: "adopt", hash: x.content, note: "", date });
      expect(await refusal(s.checker.advance(x.id, "awaiting review"))).toBe("E_INPUT");
      expect(await s.checker.advance(x.id, "awaiting review", { reason: "library gates: a duplicate of CMU_CURATED/Walk" })).toMatchObject({ state: "awaiting review", reason: expect.stringMatching(/duplicate/) });
      if (live) await s.owner.decide(x.id, { as: "archive", hash: x.content, note: "the contract's test, archived", date }); // out of the owner's queue
    });
  });
}

contract("local", local);
contract("hosted (the Worker on a stand-in D1)", worker);
const deployedStores = deployed();
if (deployedStores) contract("hosted (the deployed Worker)", deployedStores, true);
else it.skip("the intake store's contract on the deployed Worker: a deferred proof (G9, once O8's Worker is deployed; set M3A_INTAKE_HOSTED)", () => {});

// What the runbook (services/intake/README.md) says of the Worker's doors, held to the Worker in this process: a key
// of another shape is refused by every route the runbook names as taking a key, and a sign-in writes nothing before
// GitHub names the account.
describe("services/intake/README.md on the Worker in this process", () => {
  const readme = readFileSync(join(import.meta.dirname, "../../../services/intake/README.md"), "utf8").replace(/\s+/g, " ");
  const at = () => new Date("2026-10-19T12:00:00Z"), page = "http://localhost:4177/src/contributors/";

  it("names every route that takes a key, and each refuses a key of another shape, an empty one too, with 401 E_KEY", async () => {
    const said = /Every route that takes a key refuses any other in `x-m3a-key`, an empty one too, with 401 `E_KEY`: ([^;]+);/.exec(readme)?.[1] ?? "";
    const named = [...said.matchAll(/`(\/[^`]*)`( and the routes under it)?/g)].map((m) => ({ path: m[1]!, under: m[2] !== undefined }));
    const id = "s-0123456789abcdef", routes: [string, string, unknown?][] = [
      ["POST", "/submit", { kind: "clip", text: "{}" }], ["GET", "/submissions"], ["GET", `/submissions/${id}`],
      ["POST", `/submissions/${id}/advance`, { to: "checking" }], ["POST", `/submissions/${id}/decide`, {}], ["GET", "/owner"],
      ["GET", "/me"], ["POST", "/auth/signout"], ["GET", "/keys"], ["POST", "/keys", {}], ["POST", `/keys/${"a".repeat(64)}/revoke`],
      ["POST", "/keys/pair", { code: "0".repeat(32) }],
    ];
    expect(routes.filter(([, p]) => !named.some((n) => p === n.path || (n.under && p.startsWith(`${n.path}/`)))).map((r) => r.slice(0, 2).join(" "))).toEqual([]);
    const f = workerFetch(testEnv(), at);
    for (const key of ["", "k".repeat(31), "a key with spaces, 32 characters or more", `${"k".repeat(31)}é`]) {
      for (const [method, path, body] of routes) {
        const r = await f(`https://intake.test${path}`, { method, headers: { "x-m3a-key": key, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const error = String(((await r.json()) as { error?: unknown }).error);
        // the shape's own refusal, which says what a key is, not the lookup's
        expect([method, path, key, r.status, error.startsWith("E_KEY: ") && error.includes(KEY_IS)]).toEqual([method, path, key, 401, true]);
      }
    }
  });

  it("says a sign-in writes nothing to the database before GitHub names the account, its callback reading one row first, by its state", async () => {
    expect(readme).toMatch(/a signed state, so starting one touches no table/);
    expect(readme).toMatch(/a few sign-ins, none of which writes to the database before GitHub names the account \(its callback reads one row first, by its state, to tell a sign-in used already\)/);
    const env = testEnv(), prepare = env.DB.prepare, read: string[] = [], changes = () => Number((env.DB.sql.prepare("select total_changes() as n").get() as { n: number }).n);
    env.DB.prepare = (q) => (read.push(q.replace(/\s+/g, " ").trim()), prepare(q));
    const before = changes(), asked: [number, number][] = [];
    // GitHub, asked for the token, refuses the code: it names no account
    const f = workerFetch(env, at, async () => (asked.push([read.length, changes()]), new Response(JSON.stringify({ error: "bad_verification_code" }))));
    const started = await f(`https://intake.test/auth/github?redirect_to=${encodeURIComponent(page)}&challenge=${await challengeOf("v".repeat(50))}`, { redirect: "manual" });
    expect([started.status, read]).toEqual([302, []]);
    const state = new URL(started.headers.get("location")!).searchParams.get("state")!;
    const back = await f(`https://intake.test/auth/github/callback?code=forged&state=${encodeURIComponent(state)}`, { redirect: "manual" });
    expect([back.status, back.headers.get("location"), asked, read, changes()]).toEqual([302, `${page}#error=github`, [[1, before]], [expect.stringMatching(/^select \S+(?: as \w+)? from signins where state = \?1$/)], before]);
  });

  it("describes the pairing commands' second, which prints the first 12 characters of the key's SHA-256, without quoting it", () => {
    expect(readme).toMatch(/the second, a line of Node \(an m3a agent has Node; macOS has no `sha256sum`\), prints the first 12 characters of the key's SHA-256 and nothing else/);
    expect(readme).not.toMatch(/sha256sum \||createHash|cut -c1-12/);
  });
});
