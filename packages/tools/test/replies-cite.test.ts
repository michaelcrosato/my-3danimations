// What a reply cites (D154's final check: replies sent their reader to spec/MOTION.md and spec/RECIPE.md, which an
// install doesn't carry): the manual, by a section it has; a tool; or a document of m3a's repository by its URL. Every
// string a package's source holds is read for a Markdown file it names (helpers/surfaces.ts unshipped), but the owner's
// files a tool writes in m3a's own checkout; each document named by its URL is one the repository holds; and the
// replies that carried a citation are made again. Every example's reply is read the same way on every surface
// (helpers/surfaces.ts runExamples).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { validate } from "@m3a/core";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { checkInput, hostedStore, MAX_BYTES } from "../src/intake/index.ts";
import { nodeHost } from "../src/node.ts";
import { nodeContributor } from "../src/node/intake.ts";
import { tools } from "../src/tools/index.ts";
import { exampleCwd, replyTexts, ROOT, unshipped } from "./helpers/surfaces.ts";

/** The Markdown files a package's source names that are the owner's, in m3a's own checkout, by the file naming them. */
const OWNERS: Readonly<Record<string, readonly string[]>> = {
  // m3a review writes the owner's feedback log and proposals list and says where; the list's head names PLAN.md
  "packages/tools/src/intake/feedback.ts": ["PLAN.md", "docs/FEEDBACK-LOG.md", "docs/REVIEW-PROPOSALS.md"],
  "packages/tools/src/tools/review.ts": ["docs/FEEDBACK-LOG.md", "docs/REVIEW-PROPOSALS.md"],
  // the note npm run library -- lock writes into sets.lock.json, never a reply
  "packages/library/src/node.ts": ["spec/MOTION.md"],
};

/** A directory's .ts files, deep. */
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));

/** Each string and template literal in the packages' sources (comments aside): its file and line, its text, and
 *  whether it is a path intake/types.ts repositoryFile gives as its URL. */
function literals(): { file: string; at: string; text: string; url: boolean }[] {
  const out: { file: string; at: string; text: string; url: boolean }[] = [];
  for (const pkg of readdirSync(join(ROOT, "packages"))) {
    const src = join(ROOT, "packages", pkg, "src");
    if (!existsSync(src)) continue;
    for (const path of sources(src)) {
      const sf = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true), file = relative(ROOT, path);
      const visit = (n: ts.Node): void => {
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
          const url = ts.isCallExpression(n.parent) && n.parent.expression.getText(sf) === "repositoryFile";
          out.push({ file, at: `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`, text: n.text, url });
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
  }
  return out;
}

/** The message a call refuses with. */
async function refusal(f: () => unknown): Promise<string> {
  try {
    await f();
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error("no refusal");
}

describe("what a reply cites", () => {
  it("reads a citation as the tester did: a spec or docs file is outside an install, the manual by a section it has", () => {
    expect([unshipped('add "name" (spec/MOTION.md §4)'), unshipped("as a clip's events, MOTION.md §7.2"), unshipped("see docs/TESTING.md")]).toEqual([["spec/MOTION.md"], ["MOTION.md"], ["docs/TESTING.md"]]);
    expect(unshipped('the manual\'s "Wire: graphs", MANUAL.md and https://github.com/michaelcrosato/my-3danimations/blob/main/CONTRIBUTING.md')).toEqual([]);
    expect(unshipped('the manual\'s "Wiring"')).toEqual(['the manual\'s "Wiring"']);
  });

  it("holds no string in a package's source naming a document an install doesn't carry, but the owner's files a tool writes", () => {
    const cites = literals().filter((l) => !l.url).flatMap((l) => unshipped(l.text).map((c) => ({ ...l, c })));
    expect(cites.filter((x) => !OWNERS[x.file]?.includes(x.c)).map((x) => `${x.at} ${x.c}`)).toEqual([]);
    // each exception is still there to need one
    const owned = (f: string) => [...new Set(cites.filter((x) => x.file === f).map((x) => x.c))].sort();
    expect(Object.fromEntries(Object.keys(OWNERS).map((f) => [f, owned(f)]))).toEqual(OWNERS);
  });

  it("names a document of the repository's by its URL, one the repository holds", () => {
    const urls = literals().filter((l) => l.url);
    expect([urls.length > 0, urls.filter((l) => !existsSync(join(ROOT, l.text))).map((l) => `${l.at} ${l.text}`)]).toEqual([true, []]);
  });

  it("makes the replies that cited one again: a fix names the field or the tool, edit's ops the manual's section, the intake's documents their URL", async () => {
    const { cwd, rm } = exampleCwd();
    try {
      const host = nodeHost(cwd), call = (name: string, args: object) => tools.call(name, args, { host });
      const tpose = JSON.parse(readFileSync(join(cwd, "library/sets/QUATERNIUS_3D2DGE/A_TPose.json"), "utf8")) as Record<string, unknown>;
      const replies = [
        // validate's own example (a clip without most fields, provenance among them); a clip whose skeleton, facts and
        // quality are wrong, and one whose facts name a reading its contacts didn't come from; text that isn't JSON; a
        // valid clip; and an edit of more steps than one takes
        await call("validate", { text: '{"format":"2.0","id":"DEMO/Bad","dur":0}' }),
        await call("validate", { text: JSON.stringify({ ...tpose, skeleton: "quadruped", facts: 1, quality: { ...(tpose.quality as object), fit: "close" } }) }),
        await call("validate", { text: JSON.stringify({ ...tpose, facts: { by: "m3a-facts@1", reading: "heel" } }) }),
        await call("validate", { text: "{" }),
        await call("validate", { path: "library/sets/QUATERNIUS_3D2DGE/A_TPose.json" }),
        await call("edit", { clip: "QUATERNIUS_3D2DGE/OverhandThrow", save_as: "WORKSHOP/Throw_Heavy", ops: Array.from({ length: 17 }, () => ({ op: "retime", speed: 1 })), request_id: "cites-17" }),
      ];
      expect(replies.map((r) => r.status)).toEqual(["findings", "findings", "findings", "findings", "ok", "usage"]);
      expect(replies[0]!.lines).toEqual(expect.arrayContaining(['  fix: add "legend", or make the clip with recipe.compile, edit or import, which write every field', "  fix: every clip says where it came from: its src, method, license, ai and producer"]));
      expect(replies[1]!.lines).toEqual(expect.arrayContaining(['  fix: 2.0 knows the humanoid body plan only: write "skeleton": "humanoid"', "  fix: facts are written by the tools that measure them: leave them out"]));
      expect(replies[2]!.lines).toContain("  fix: a reading's contacts are labelled; remove facts.reading, or write the reading's contacts");
      expect([replies[3]!.next, replies[4]!.next]).toEqual(["write the clip as JSON (the verdict says where the parser stopped), then validate again", 'the clip is valid; play it (the manual\'s "Wire: layers, events, root motion")']);
      expect(replies[5]!.error?.message).toBe('ops takes 1 to 16 recipe steps, not 17 (the manual\'s "Make: recipes and edits" lists them: retime, mirror, pose, ...)');
      // a set's manifest (a community pack's _set.json, read as the library loads it)
      const set = validate({ set: "PACK", content: { edition: "1", importer: "m3a import", sha256: "not-hex" }, sources: { a: { label: "a", origin: "o", license: "CC0-1.0", url: "", rest: { H0: -1 } }, b: { label: "b", origin: "o", license: "CC0-1.0", url: "" } } }, { kind: "set" });
      const fixes = set.errors.map((i) => i.fix ?? i.message);
      expect(fixes).toEqual(expect.arrayContaining(["a set's _set.json has set, title, format, legend, tier, content, sources, credit and producer", "content.sha256 is 64 lower-case hex digits: the SHA-256 content id of the set's clip files", "H0 is the pelvis's standing height in millimetres", "import measures it from the source's rest pose"]));
      // the intake's refusals: a submission too big, a hosted store without a key, a contributor's settings half set
      const refusals = [
        await refusal(() => checkInput({ kind: "clip", text: "x".repeat(MAX_BYTES + 1) })),
        await refusal(() => hostedStore({ url: "https://intake.example" }).submit({ kind: "clip", text: "{}" })),
        await refusal(() => nodeContributor(cwd, { M3A_INTAKE_URL: "https://intake.example" })),
      ];
      expect(refusals).toEqual([
        `the submission is ${MAX_BYTES + 1} bytes, over the ${MAX_BYTES}-byte limit; split the clip`,
        "submitting takes a contributor key: sign in once on the gallery's contributor page to add one (https://github.com/michaelcrosato/my-3danimations/blob/main/CONTRIBUTING.md)",
        expect.stringContaining('to send to the hosted queue (https://github.com/michaelcrosato/my-3danimations/blob/main/CONTRIBUTING.md, "Where the queue is")'),
      ]);
      expect([...replies.flatMap(replyTexts), ...set.errors.flatMap((i) => [i.message, i.fix ?? ""]), ...refusals].flatMap(unshipped)).toEqual([]);
    } finally {
      rm();
    }
  }, 30_000);
});
