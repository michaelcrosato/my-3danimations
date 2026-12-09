// `m3a review` (WP-8.2a): its example on the four surfaces, then a review in a scratch checkout from start to end. The
// queue lists a submission awaiting review with its numbers and its diff against the clip it improves, and the sampled
// clips; the export is the gallery's input, the clips it names first; a review made from it (the gallery's
// m3a.review/1) changes the right states and files (the store, the clip's review field through the writer, its set's
// content id and lock, the feedback log by theme, the proposals list) and leaves catalog.tsv alone; applying it twice
// changes no byte; a decision on a clip or submission that changed since it was queued is refused as stale with nothing
// written; and each wrong call is refused naming the fix. The log is the repository's own, copied: the sources a review
// adds are numbered on from its last, and a theme's row is matched by its Sources cell, so the log can grow as its
// rules say. The proposals list knows a proposal by an entry that is it (wrapped, or marked as taken up), never by its
// words inside another entry, so a visitor's entry can't hold back the owner's.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { join } from "node:path";
import { serialize, type Clip } from "@m3a/core";
import { TIERS } from "@m3a/library";
import { openLibrary } from "@m3a/library/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { motionHash, PROPOSALS_HEAD, REVIEW_ID, withProposals, type Queue, type ReviewFile } from "../src/intake/index.ts";
import { nodeReviewHost } from "../src/node/intake.ts";
import { Registry, type Reply } from "../src/registry/index.ts";
import { REVIEW } from "../src/tools/index.ts";
import { QUEUE_FILE } from "../src/tools/review.ts";
import { runExamples } from "./helpers/surfaces.ts";
import { checkout, libraryClip, ROOT, SET, TODAY, type Checkout } from "./review-helpers.ts";

/** The two formats' JSON Schemas (services/intake/schemas), compiled. */
const schema = (name: string) => new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync(join(ROOT, "services/intake/schemas", name), "utf8")) as object);

describe("review on every surface", () => runExamples(REVIEW));

describe("the proposals list", () => {
  const flag = { kind: "task", text: "fix `MESH2MOTION/Dance_Charleston@5e47c4ac9cec` (flagged)" } as const;

  it("writes the owner's proposal though a visitor's entry holds its words (suppress.json)", () => {
    const visitor = withProposals(null, [{ kind: "task", text: `\`MESH2MOTION/Jump_2@8aa350486863\` task · ${flag.text}` }], "2026-12-08");
    expect(visitor.text.split("\n").slice(-3)).toEqual(["- 2026-12-08 · task · `MESH2MOTION/Jump_2@8aa350486863` task · fix `MESH2MOTION/Dance_Charleston@5e47c4ac9cec`", "  (flagged)", ""]);
    const owner = withProposals(visitor.text, [flag], "2026-12-08");
    expect([owner.added, owner.text.endsWith(`\n- 2026-12-08 · task · ${flag.text}\n`)]).toEqual([1, true]);
    expect(withProposals(owner.text, [flag], "2026-12-09")).toEqual({ text: owner.text, added: 0 });
  });

  it("holds a wrapped entry and one marked as taken up, and writes a proposal given twice once", () => {
    // the repository's first entry, as the owner marked it taken up
    const doc = `${PROPOSALS_HEAD}\n- 2026-10-22 · task · fix \`CMU_CURATED/Jump_Twist@3ab846fac374\` (flagged): The character never gets to the actually\n  jump, just leading up to it, which was fine **Taken up in v0.59.0** (D135): cut again to the flip itself.\n`;
    const taken = "fix `CMU_CURATED/Jump_Twist@3ab846fac374` (flagged): The character never gets to the actually jump, just leading up to it, which was fine";
    expect(withProposals(doc, [{ kind: "task", text: taken }], "2026-12-08").added).toBe(0);
    expect(withProposals(doc, [{ kind: "task", text: taken.slice(0, -5) }], "2026-12-08").added).toBe(1); // its words alone are not it
    const long = { kind: "threshold", text: `\`S/C@0123456789ab\`: ${"a long reason ".repeat(20).trim()}` } as const, once = withProposals(PROPOSALS_HEAD, [long, long], "2026-12-08");
    expect([once.added, once.text.split("\n").length > 8]).toEqual([1, true]);
    expect(withProposals(once.text, [long], "2026-12-09").added).toBe(0);
  });
});

describe("a review in a scratch checkout", () => {
  /** `n`: the source number the review's notes get, one past the copied log's last `### F<n>`. */
  let co: Checkout, sub: string, other: string, n: number;
  const reg = new Registry(REVIEW), call = (args: object, host = co.host) => reg.call("review", args, { host, form: "cli" });
  const files = () => Object.fromEntries([...["library/sets.lock.json", "docs/FEEDBACK-LOG.md"], ...readdirSync(join(co.cwd, "library/sets", SET)).map((f) => `library/sets/${SET}/${f}`), ...readdirSync(join(co.cwd, ".cache/intake")).filter((f) => f.endsWith(".json")).map((f) => `.cache/intake/${f}`)].map((f) => [f, co.file(f)]));
  /** Walk_Loop with its head turned `deg` more at every key: an improvement's motion. */
  const walk = (deg: number): Clip => ((c) => ({ ...c, keys: c.keys.map((k) => ({ ...k, head: (k as unknown as { head: number[] }).head.map((v, i) => (i === 0 ? v + deg : v)) })) }) as Clip)(libraryClip(`${SET}/Walk_Loop`));

  beforeAll(async () => {
    co = checkout();
    n = Math.max(0, ...[...co.file("docs/FEEDBACK-LOG.md").matchAll(/^### F(\d+) /gm)].map((m) => Number(m[1]))) + 1;
    const alice = co.store("contributor", "alice"), checker = co.store("checker");
    for (const [i, c] of [walk(2), { ...walk(0), desc: "walks, kept as it is" }].entries()) {
      const s = await alice.submit({ kind: "clip", text: serialize(c), improves: `${SET}/Walk_Loop` });
      await checker.advance(s.id, "checking");
      await checker.advance(s.id, "awaiting review", { report: { gates: "pass", n: i } });
      if (i === 0) sub = s.id;
      else other = s.id;
    }
  }, 60_000);
  afterAll(() => co.rm());

  it("lists each submission awaiting review with its numbers and its diff against the clip it improves, and the sampled clips", async () => {
    const r = await call({});
    expect([r.status, r.verdict]).toEqual(["ok", "review: 2 submissions awaiting review, 20 sampled clips (local store)"]);
    const d = r.data as { submissions: Queue["submissions"]; clips: Queue["clips"] }, s = d.submissions.find((x) => x.id === sub)!;
    expect(s).toMatchObject({ kind: "clip", contributor: "alice", improves: `${SET}/Walk_Loop`, report: { gates: "pass" }, numbers: { verdict: expect.any(String), keys: 20 }, diff: { against: `${SET}/Walk_Loop`, hash: motionHash(libraryClip(`${SET}/Walk_Loop`)) } });
    expect(s.diff!.max).toBeGreaterThan(0);
    expect(d.submissions.find((x) => x.id === other)!.diff!.max).toBe(0); // the same motion, its description changed
    expect(d.clips.map((c) => c.id.split("/")[0])).toEqual(Array(8).fill(SET));
    expect(d.clips.every((c) => c.ref === `${c.id}@${c.hash.slice(0, 12)}` && c.review === null && !c.stale)).toBe(true);
    expect(r.next).toMatch(/^decide on refs as listed: `review adopt s-[0-9a-f]{16}@[0-9a-f]{12} --note <your reason>`/);
  });

  it("exports the queue as the gallery's input, with each submission's text", async () => {
    const r = await call({ do: "export" }), q = JSON.parse(co.file(QUEUE_FILE)) as Queue;
    expect([r.status, (r.data as { path: string }).path]).toEqual(["ok", QUEUE_FILE]);
    expect([q.schema, q.store, q.date, q.submissions.length, q.clips.length]).toEqual(["m3a.review-queue/1", "local", TODAY, 2, 20]);
    expect(JSON.parse(q.submissions.find((x) => x.id === sub)!.text!)).toEqual(walk(2));
    const valid = schema("queue.schema.json");
    expect(valid(q), JSON.stringify(valid.errors)).toBe(true);
  });

  it("exports the clips it names first, whatever their review, then the sample up to 20; a list names none", async () => {
    // one by id, one by its ref, one reviewed and current (to look at again): each once, first, in that order
    const sampled = (JSON.parse(co.file(QUEUE_FILE)) as Queue).clips.map((c) => c.id), named = [`${SET}/Walk_Loop`, sampled[5]!, sampled[2]!];
    const at = (id: string) => `${id}@${motionHash(libraryClip(id)).slice(0, 12)}`;
    const r = await call({ do: "export", on: `${named[0]}, ${at(named[1]!)},${named[2]},${named[0]}` }), q = JSON.parse(co.file(QUEUE_FILE)) as Queue;
    expect([r.status, r.verdict]).toEqual(["ok", `review export: 2 submissions awaiting review, 20 sampled clips (3 named first) (local store), written to ${QUEUE_FILE}`]);
    expect(q.clips.slice(0, 3).map((c) => c.id)).toEqual(named);
    expect(new Set(q.clips.map((c) => c.id)).size).toBe(20);
    expect(q.clips.slice(3).map((c) => c.id)).toEqual(sampled.filter((id) => !named.includes(id)).slice(0, 17));
    const valid = schema("queue.schema.json");
    expect(valid(q), JSON.stringify(valid.errors)).toBe(true);
    expect([(await call({ do: "list", on: named[0] })).error?.message, (await call({ do: "export", on: `${SET}/Nope` })).error?.message]).toEqual(["list takes no on", expect.stringMatching(new RegExp(`^library: no clip "${SET}/Nope"`))]);
  });

  it("applies a review: the right states and files change; applying it twice changes no byte", async () => {
    const q = JSON.parse(co.file(QUEUE_FILE)) as Queue, [c1, c2] = q.clips, catalog = co.file(`library/sets/${SET}/catalog.tsv`), lock0 = co.file("library/sets.lock.json");
    const review: ReviewFile = {
      schema: REVIEW_ID,
      decisions: [
        { id: sub, hash: q.submissions.find((x) => x.id === sub)!.hash, as: "adopt", note: "foot contact: the head turn reads better" },
        { id: other, hash: q.submissions.find((x) => x.id === other)!.hash, as: "reject", note: "no change to the motion", theme: "WP sizes" },
        { id: c1!.id, hash: c1!.hash, as: "approve", note: "clean" },
        { id: c2!.id, hash: c2!.hash, as: "flag", note: "threshold: its jitter passes but reads" },
      ],
    };
    writeFileSync(join(co.cwd, "review.json"), JSON.stringify(review));
    const valid = schema("review.schema.json");
    expect([valid(review), valid({ ...review, decisions: [{ ...review.decisions[0]!, as: "approve" }] }), valid({ ...review, by: "owner\nx" })], JSON.stringify(valid.errors)).toEqual([true, false, false]); // the schema reads as parseReview does
    const r = await call({ do: "ingest", on: "review.json" });
    expect([r.status, r.verdict]).toEqual(["ok", `review ingest: 4 decisions, 4 applied, 0 already, 0 stale, 0 refused; 3 notes in docs/FEEDBACK-LOG.md (F${n}), 2 proposals in docs/REVIEW-PROPOSALS.md`]);
    const owner = co.store("owner");
    expect([(await owner.get(sub))!.state, (await owner.get(sub))!.decision, (await owner.get(other))!.state]).toEqual(["adopted", { as: "adopt", hash: q.submissions.find((x) => x.id === sub)!.hash, note: "foot contact: the head turn reads better", by: "owner", date: TODAY }, "rejected"]);
    const clip = (id: string) => JSON.parse(co.file(`library/sets/${id}.json`)) as Clip;
    expect([clip(c1!.id).review, clip(c2!.id).review]).toEqual([{ state: "approved", by: "owner", date: TODAY, motion: c1!.hash, note: "clean" }, { state: "flagged", by: "owner", date: TODAY, motion: c2!.hash, note: "threshold: its jitter passes but reads" }]);
    expect(co.file(`library/sets/${c1!.id}.json`)).toBe(serialize(clip(c1!.id))); // the canonical serializer's bytes
    expect([co.file(`library/sets/${SET}/catalog.tsv`) === catalog, co.file("library/sets.lock.json") === lock0]).toEqual([true, false]);
    expect(() => openLibrary({ dir: join(co.cwd, "library/sets"), tiers: TIERS, packs: {}, warn: () => {} }).verify()).not.toThrow(); // content id and lock agree
    const log = co.file("docs/FEEDBACK-LOG.md").replace(/\n {2}/g, " ");
    expect(log).toMatch(new RegExp(`\n### F${n} · 2026-10-19 · A review from the ground station \\(owner\\)\n\n- \\*\\*F${n}\\.1\\*\\* \\(foot contact, watch\\) \`s-[0-9a-f]{16}@[0-9a-f]{12}\` adopted: the head turn reads better\n`));
    // an existing theme gains the source at the end of its Sources cell; a new one starts its row with it
    expect(log).toMatch(new RegExp(`\n\\| WP sizes \\| [^|\n]+ \\| [^|\n]*, F${n} \\|`));
    expect(log).toMatch(new RegExp(`\n\\| Foot contact \\| watch \\| F${n} \\| When it reaches three sources`));
    expect(log).toContain(`(review notes, watch) \`${c1!.ref}\` approved: clean`);
    const proposals = co.file("docs/REVIEW-PROPOSALS.md").replace(/\n {2}/g, " ");
    expect(proposals).toContain(`- 2026-10-19 · threshold · \`${c2!.ref}\`: its jitter passes but reads`);
    expect(proposals).toContain(`- 2026-10-19 · task · fix \`${c2!.ref}\` (flagged): its jitter passes but reads`);
    const before = files(), again = await call({ do: "ingest", on: "review.json" });
    expect(again.verdict).toBe("review ingest: 4 decisions, 0 applied, 4 already, 0 stale, 0 refused");
    expect([files(), co.file("docs/REVIEW-PROPOSALS.md").replace(/\n {2}/g, " ")]).toEqual([before, proposals]);
  });

  it("decides a batch of refs from the command line, and refuses as stale a clip or submission that changed since it was queued", async () => {
    const q = JSON.parse(co.file(QUEUE_FILE)) as Queue, [, , c3, c4] = q.clips, host = nodeReviewHost(co.cwd, { today: () => TODAY, env: {} });
    const moved = { ...libraryClip(c3!.id), keys: walk(5).keys.slice(0, 2).map((k, i) => ({ ...k, t: i * 0.1 })), dur: 0.2 } as Clip;
    host.writeClips(SET, [moved]); // c3 changes after it was queued, through the writer
    const was = co.file(`library/sets/${c3!.id}.json`), r = await call({ do: "approve", on: `${c3!.ref},${c4!.ref}`, note: "batch" });
    expect([r.status, r.verdict]).toEqual(["findings", `review approve: 2 decisions, 1 applied, 0 already, 1 stale, 0 refused; 1 note in docs/FEEDBACK-LOG.md (F${n + 1})`]);
    expect(r.lines[0]).toMatch(new RegExp(`^stale: approve ${c3!.id}: ${c3!.id}'s motion changed since it was queued \\(made on ${c3!.hash.slice(0, 12)}, it is [0-9a-f]{12} now\\)`));
    expect([co.file(`library/sets/${c3!.id}.json`), (JSON.parse(co.file(`library/sets/${c4!.id}.json`)) as Clip).review?.state]).toEqual([was, "approved"]);
    // a submission whose stored text changed since it was checked: its content hash no longer holds
    const fresh = await co.store("contributor", "alice").submit({ kind: "clip", text: serialize(walk(3)) }), checker = co.store("checker");
    await checker.advance(fresh.id, "checking");
    await checker.advance(fresh.id, "awaiting review");
    const rec = join(co.cwd, ".cache/intake", `${fresh.id}.json`);
    writeFileSync(rec, readFileSync(rec, "utf8").replace("Walk_Loop", "Walk_Loop2"));
    const s = await call({ do: "adopt", on: `${fresh.id}@${fresh.content.slice(0, 12)}` });
    expect([s.status, (s.data as { outcomes: { outcome: string; why: string }[] }).outcomes[0]]).toEqual(["findings", { id: fresh.id, as: "adopt", outcome: "stale", why: expect.stringMatching(/changed since the decision was made/) }]);
    expect((await co.store("owner").get(fresh.id))!.state).toBe("awaiting review");
    expect((await call({ do: "reject", on: `${sub}@${"0".repeat(12)}` })).lines[0]).toMatch(/^stale: reject s-/);
  });

  it("refuses wrong calls naming the fix", async () => {
    const said = (r: Reply) => [r.status, r.error?.code, r.error?.message];
    expect(said(await call({ do: "approve", on: `${SET}/Walk_Loop` }))).toEqual(["usage", "E_ARGS", `"${SET}/Walk_Loop" has no hash: give each ref as m3a review lists it, id@hash, the hash the decision is made on`]);
    expect(said(await call({ do: "approve", on: `${sub}@${"a".repeat(12)}` }))).toEqual(["usage", "E_ARGS", expect.stringMatching(/^approve on refs: decisions\[0\]\.as is adopt, archive or reject for a submission, not "approve"/)]);
    expect(said(await call({ do: "list", note: "x" }))).toEqual(["usage", "E_ARGS", "list takes no note"]);
    expect(said(await call({ do: "ingest" }))).toEqual(["usage", "E_ARGS", "ingest names the review file (on), or gives its JSON"]);
    expect(said(await call({ do: "ingest", on: '{"schema":"m3a.review/0"}' }))).toEqual(["usage", "E_REVIEW", expect.stringMatching(/^the review is no m3a.review\/1 object/)]);
    // a reviewer's name goes into a Markdown heading of the feedback log: one line; proposals are a list
    expect(said(await call({ do: "ingest", on: JSON.stringify({ schema: REVIEW_ID, by: "owner\n### F99 · not a review", decisions: [] }) }))).toEqual(["usage", "E_REVIEW", expect.stringMatching(/^the review by is a name on one line/)]);
    expect(said(await call({ do: "ingest", on: JSON.stringify({ schema: REVIEW_ID, decisions: [], proposals: "threshold: x" }) }))).toEqual(["usage", "E_REVIEW", expect.stringMatching(/^the review proposals is a list/)]);
    writeFileSync(join(co.cwd, "bad.json"), JSON.stringify({ schema: REVIEW_ID, decisions: [{ id: "walk", hash: "0".repeat(12), as: "approve" }] }));
    expect(said(await call({ do: "ingest", on: "bad.json" }))).toEqual(["error", "E_REVIEW", expect.stringMatching(/decisions\[0\]\.id is a submission id/)]);
    expect(said(await reg.call("review", {}, { host: {} }))).toEqual(["usage", "E_HOST", expect.stringMatching(/^this surface keeps no intake store/)]);
    const bare = checkout(true);
    try {
      const r = await call({ do: "flag", on: `${SET}/Walk_Loop@${motionHash(libraryClip(`${SET}/Walk_Loop`)).slice(0, 12)}` }, bare.host);
      expect([r.status, r.lines[0]]).toEqual(["findings", `refused: flag ${SET}/Walk_Loop: a clip's review is written into library/sets/: run m3a review in the repository's checkout`]);
    } finally {
      bare.rm();
    }
  });
});
