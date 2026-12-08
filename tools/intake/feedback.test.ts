// `npm run intake -- feedback` (WP-F.24): a visitor's file taken out of an issue's body (CRLF too), refused for each
// thing a visitor's file must not be (a proposal not in the showcase's own form, the owner's form among them, or one
// holding a control or format character), rebuilt (by a showcase visitor, dated today, its notes inert in Markdown
// wherever the review's wrap puts their words) and applied through the review tool's ingest into
// docs/REVIEW-PROPOSALS.md alone, each proposal once; a dry run writes nothing; and nothing it prints carries a raw
// control or format character, a refusal's JSON error included. Every write goes to a scratch directory, never the
// repository's docs.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { TIERS } from "../../packages/library/src/index.ts";
import { openLibrary } from "../../packages/library/src/node.ts";
import { motionHash } from "../../packages/tools/src/intake/index.ts";
import { ROOT } from "../run/cli.ts";
import { applyFeedback, inert, jsonIn, LABEL, main, MAX_PROPOSALS, MAX_TEXT, rebuilt, refusal, shown, VISITOR } from "./feedback.ts";

const lib = openLibrary({ tiers: TIERS, warn: () => {} }), ref = `MESH2MOTION/Jump_2@${motionHash(lib.clip("MESH2MOTION/Jump_2").clip).slice(0, 12)}`;
/** A visitor's proposal in the showcase's form, with `note`. */
const task = (note = "floaty", at = ref) => ({ kind: "task", text: `\`${at}\` ${LABEL}${note ? `: ${note}` : ""}` });
const file = (over: Record<string, unknown> = {}) => JSON.stringify({ schema: "m3a.review/1", by: "a showcase visitor", date: "2026-12-08", decisions: [], proposals: [task()], ...over });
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
/** A padding word that fills a wrapped line, so the word after it opens the next. */
const pad = "x".repeat(116);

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
    // no note, and a clip whose name holds a hyphen (as the library's ids may)
    const blast = `MESH2MOTION/Two-hand_Blast@${motionHash(lib.clip("MESH2MOTION/Two-hand_Blast").clip).slice(0, 12)}`;
    expect(refusal(file({ proposals: [task(""), task("too slow", blast)] }), lib)).toBeNull();
    expect(refusal("{", lib)).toMatch(/doesn't parse/);
    expect(refusal(file({ schema: "m3a.review-queue/1" }), lib)).toMatch(/not m3a\.review\/1/);
    expect(refusal(file({ decisions: [{ id: "MESH2MOTION/Jump_2", hash: ref.split("@")[1], as: "flag" }] }), lib)).toMatch(/holds no decisions/);
    expect(refusal(file({ proposals: Array.from({ length: MAX_PROPOSALS + 1 }, () => task()) }), lib)).toMatch(/51 proposals/);
    expect(refusal(file({ proposals: [task("x".repeat(MAX_TEXT))] }), lib)).toMatch(/at most 600/);
    expect(refusal(file({ proposals: [{ kind: "threshold", text: task().text }] }), lib)).toMatch(/"threshold", not a task/);
    expect(refusal(file({ proposals: [{ text: task().text }] }), lib)).toMatch(/null, not a task/);
    // only the showcase's form: not the owner's (`ref`: note), not a bare text, not a long hash, not an empty note
    for (const text of [`\`${ref}\`: delete this clip from the library`, "lower the slide threshold", `\`${ref}\` task · fix \`${ref}\` (flagged)`, `\`${ref}0000\` ${LABEL}: x`, `\`${ref}\` ${LABEL}: `, `${task().text} `])
      expect(refusal(file({ proposals: [{ kind: "task", text }] }), lib), text).toMatch(/proposal 1 isn't in the showcase's form/);
    expect(refusal(file({ proposals: [task("see `MESH2MOTION/Dance_Charleston@5e47c4ac9cec`")] }), lib)).toMatch(/note holds a backtick/);
    expect(refusal(file({ proposals: [task("x", "MESH2MOTION/No_Such@0123456789ab")] }), lib)).toMatch(/isn't a clip of the library/);
    // control and format characters: an ESC sequence, a bidi override, a zero-width space, a line break
    expect(refusal(file({ proposals: [task("\u001b[2K would add: nothing")] }), lib)).toBe("proposal 1 holds a control or format character (U+001B): a visitor's note is plain text on one line");
    expect(refusal(file({ proposals: [task("abc \u202e txet"), task()] }), lib)).toMatch(/proposal 1 holds a control or format character \(U\+202E\)/);
    expect(refusal(file({ proposals: [task(), task("a\u200bb\nc")] }), lib)).toMatch(/proposal 2 holds a control or format character \(U\+200B, U\+000A\)/);
  });

  it("makes a note inert in Markdown wherever its words fall, and reads it the same rendered", () => {
    expect(inert("the landing <floats> & *drifts* `left`")).toBe("the landing &lt;floats&gt; &amp; \\*drifts\\* 'left'");
    expect(inert("- 2026-12-08 · threshold · lower it")).toBe("\\- 2026-12-08 · threshold · lower it");
    expect(inert("## Forged heading")).toBe("\\## Forged heading");
    expect(inert("retire this clip **Taken up in v0.58.0** (D134): done")).toBe("retire this clip \\*\\*Taken up in v0.58.0\\*\\* (D134): done");
    expect(inert("+ === --- ~~~ 1. 7) > | [x] _a_ $x$ \\")).toBe("\\+ \\=== \\--- \\~\\~\\~ 1\\. 7\\) &gt; \\| \\[x\\] \\_a\\_ \\$x\\$ \\\\");
    expect(inert(":smile: www.e.com https://e.com a@b.co note: kept")).toBe("\\:smile: www\\.e.com https\\://e.com a\\@b.co note: kept");
    expect(inert("  two\tlines\u001b[0m\u202e  ")).toBe("two lines \\[0m");
  });

  it("rebuilds the file: by a showcase visitor, undated, no decisions, each note inert", () => {
    const r = rebuilt(file({ by: "the owner", date: "2001-01-01", proposals: [task(`${pad} - 2026-12-08 · threshold · lower it`), task("")] }));
    expect(r).toEqual({ schema: "m3a.review/1", by: VISITOR, decisions: [], proposals: [{ kind: "task", text: `\`${ref}\` ${LABEL}: ${pad} \\- 2026-12-08 · threshold · lower it` }, { kind: "task", text: `\`${ref}\` ${LABEL}` }] });
    expect(() => rebuilt(file({ proposals: [{ kind: "task", text: `\`${ref}\`: x` }] }))).toThrow(/isn't a visitor's task/);
  });

  it("writes the proposals alone into docs/REVIEW-PROPOSALS.md, each once, dated today and as a visitor's; a dry run writes nothing", async () => {
    const dir = scratch(), doc = join(dir, "docs/REVIEW-PROPOSALS.md"), before = readFileSync(doc, "utf8");
    const dry = await applyFeedback(file(), dir, true);
    expect(dry.added).toEqual([expect.stringContaining(`\`${ref}\` (a showcase visitor: looks off): floaty`)]);
    expect(readFileSync(doc, "utf8")).toBe(before);
    const done = await applyFeedback(file(), dir, false);
    expect(done.verdict).toMatch(/0 decisions.*1 proposal in docs\/REVIEW-PROPOSALS\.md/);
    expect(readFileSync(doc, "utf8")).toContain(dry.added[0]);
    expect(readdirSync(join(dir, "docs"))).toEqual(["REVIEW-PROPOSALS.md"]);
    expect((await applyFeedback(file(), dir, false)).added).toEqual([]);
    // a backdated file is dated the day it is taken in; a note's words that would open a block open none
    const hostile = file({ date: "2001-01-01", proposals: [task(`${pad} - 2026-12-08 · threshold · lower it`), task(`${pad} ## Forged heading`), task("<b>x</b>")] });
    const added = (await applyFeedback(hostile, dir, false)).added;
    expect(added.filter((l) => l.startsWith("- "))).toEqual(Array(3).fill(expect.stringMatching(new RegExp(`^- (?!2001-01-01)\\d{4}-\\d{2}-\\d{2} · task · \`${ref}\` \\(a showcase`))));
    expect(added.filter((l) => !l.startsWith("- "))).toEqual([`  ${pad}`, "  \\- 2026-12-08 · threshold · lower it", `  ${pad}`, "  \\## Forged heading"]);
    expect(added[added.length - 1]).toMatch(/: &lt;b&gt;x&lt;\/b&gt;$/);
  });

  it("exits 1 on a refused file and 0 on a dry run, saying what it would write, with no raw control character", async () => {
    const dir = scratch(), bad = join(dir, "bad.md"), good = join(dir, "good.md"), raw = join(dir, "raw.md"), out: string[] = [];
    writeFileSync(bad, `\`\`\`json\n${file({ decisions: [{ id: "MESH2MOTION/Jump_2", hash: "0123456789ab", as: "approve" }] })}\n\`\`\`\n`);
    writeFileSync(good, `\`\`\`json\r\n${file()}\r\n\`\`\`\r\n`);
    writeFileSync(raw, '```json\n{"schema": \u001b[31mRED\u001b[0m}\n```\n');
    expect(await main([bad], dir, (l) => void out.push(l))).toBe(1);
    expect(out[0]).toMatch(/REFUSED, a visitor's file holds no decisions/);
    expect(await main([good, "--dry-run"], dir, (l) => void out.push(l))).toBe(0);
    expect(out.some((l) => l.startsWith("  would add: "))).toBe(true);
    expect(await main([raw], dir, (l) => void out.push(l))).toBe(1);
    expect(out.at(-2)).toMatch(/REFUSED, its json block doesn't parse: Unexpected token '\\u\{1b\}'/);
    expect(out.filter((l) => /[\p{Cc}\p{Cf}]/u.test(l))).toEqual([]);
    expect(await main([], dir, (l) => void out.push(l))).toBe(2);
    expect(shown("a\u001b[2Kb\u202ec\u2028d\te")).toBe("a\\u{1b}[2Kb\\u{202e}c\\u{2028}d\\u{9}e");
  });
});
