// `npm run intake -- feedback` (WP-F.24): a visitor's file taken out of an issue's body (CRLF too), refused for each
// thing a visitor's file must not be, and applied through the review tool's ingest into docs/REVIEW-PROPOSALS.md alone,
// each proposal once; a dry run writes nothing. Every write goes to a scratch directory, never the repository's docs.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { TIERS } from "../../packages/library/src/index.ts";
import { openLibrary } from "../../packages/library/src/node.ts";
import { motionHash } from "../../packages/tools/src/intake/index.ts";
import { ROOT } from "../run/cli.ts";
import { applyFeedback, jsonIn, main, MAX_PROPOSALS, MAX_TEXT, refusal } from "./feedback.ts";

const lib = openLibrary({ tiers: TIERS, warn: () => {} }), ref = `MESH2MOTION/Jump_2@${motionHash(lib.clip("MESH2MOTION/Jump_2").clip).slice(0, 12)}`;
const file = (over: Record<string, unknown> = {}) => JSON.stringify({ schema: "m3a.review/1", by: "a showcase visitor", date: "2026-12-08", decisions: [], proposals: [{ kind: "task", text: `\`${ref}\` (a showcase visitor: looks off): floaty` }], ...over });
const dirs: string[] = [];
/** A scratch working directory holding a copy of the repository's proposals doc. */
function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "m3a-feedback-"));
  dirs.push(dir);
  mkdirSync(join(dir, "docs"));
  writeFileSync(join(dir, "docs/REVIEW-PROPOSALS.md"), readFileSync(join(ROOT, "docs/REVIEW-PROPOSALS.md"), "utf8"));
  return dir;
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe("intake feedback", () => {
  it("takes the json block out of an issue's body, CRLF or not, or the file's own JSON", () => {
    const body = `words\n\n<details><summary>x</summary>\n\n\`\`\`json\n${file()}\n\`\`\`\n\n</details>\n`;
    expect(jsonIn(body)).toBe(file());
    expect(jsonIn(body.replace(/\n/g, "\r\n"))).toBe(file());
    expect(jsonIn(`  ${file()}\n`)).toBe(file());
    expect(jsonIn("no block here")).toBeNull();
  });

  it("refuses what a visitor's file must not be, saying why", () => {
    expect(refusal(file(), lib)).toBeNull();
    expect(refusal("{", lib)).toMatch(/doesn't parse/);
    expect(refusal(file({ schema: "m3a.review-queue/1" }), lib)).toMatch(/not m3a\.review\/1/);
    expect(refusal(file({ decisions: [{ id: "MESH2MOTION/Jump_2", hash: ref.split("@")[1], as: "flag" }] }), lib)).toMatch(/holds no decisions/);
    expect(refusal(file({ proposals: Array.from({ length: MAX_PROPOSALS + 1 }, () => ({ kind: "task", text: `\`${ref}\`: x` })) }), lib)).toMatch(/51 proposals/);
    expect(refusal(file({ proposals: [{ kind: "task", text: `\`${ref}\`: ${"x".repeat(MAX_TEXT)}` }] }), lib)).toMatch(/at most 600/);
    expect(refusal(file({ proposals: [{ kind: "task", text: "lower the slide threshold" }] }), lib)).toMatch(/doesn't start with a clip's ref/);
    expect(refusal(file({ proposals: [{ kind: "threshold", text: `\`${ref}\`: x` }] }), lib)).toMatch(/"threshold", not a task/);
    expect(refusal(file({ proposals: [{ text: `\`${ref}\`: x` }] }), lib)).toMatch(/null, not a task/);
    expect(refusal(file({ proposals: [{ kind: "task", text: "`MESH2MOTION/No_Such@0123456789ab`: x" }] }), lib)).toMatch(/isn't a clip of the library/);
  });

  it("writes the proposals alone into docs/REVIEW-PROPOSALS.md, each once; a dry run writes nothing", async () => {
    const dir = scratch(), doc = join(dir, "docs/REVIEW-PROPOSALS.md"), before = readFileSync(doc, "utf8");
    const dry = await applyFeedback(file(), dir, true);
    expect(dry.added).toEqual([expect.stringContaining(`\`${ref}\` (a showcase visitor: looks off): floaty`)]);
    expect(readFileSync(doc, "utf8")).toBe(before);
    const done = await applyFeedback(file(), dir, false);
    expect(done.verdict).toMatch(/0 decisions.*1 proposal in docs\/REVIEW-PROPOSALS\.md/);
    expect(readFileSync(doc, "utf8")).toContain(dry.added[0]);
    expect(readdirSync(join(dir, "docs"))).toEqual(["REVIEW-PROPOSALS.md"]);
    expect((await applyFeedback(file(), dir, false)).added).toEqual([]);
  });

  it("exits 1 on a refused file and 0 on a dry run, saying what it would write", async () => {
    const dir = scratch(), bad = join(dir, "bad.md"), good = join(dir, "good.md"), out: string[] = [];
    writeFileSync(bad, `\`\`\`json\n${file({ decisions: [{ id: "MESH2MOTION/Jump_2", hash: "0123456789ab", as: "approve" }] })}\n\`\`\`\n`);
    writeFileSync(good, `\`\`\`json\r\n${file()}\r\n\`\`\`\r\n`);
    expect(await main([bad], dir, (l) => void out.push(l))).toBe(1);
    expect(out[0]).toMatch(/REFUSED, a visitor's file holds no decisions/);
    expect(await main([good, "--dry-run"], dir, (l) => void out.push(l))).toBe(0);
    expect(out.some((l) => l.startsWith("  would add: "))).toBe(true);
    expect(await main([], dir, (l) => void out.push(l))).toBe(2);
  });
});
