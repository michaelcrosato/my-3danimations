// `npm run intake -- feedback <file | issue number> [--dry-run]` (WP-F.24): a showcase visitor's feedback into the
// owner's review queue. It reads a file, or a GitHub issue's body (`gh api repos/<repo>/issues/<n> --jq .body`, REST:
// GraphQL is refused in cloud sessions), its line ends made \n, and takes the fenced json block out of it (a file that
// is the JSON itself is read as it is). It refuses, saying why, a block that isn't m3a.review/1, that holds any
// decision (a visitor's decision ingested would write the owner's review into a clip: map-feedback-handoff), more than
// 50 proposals, a proposal that isn't a task, one over 600 characters, or one that doesn't start with a backticked
// ref of a library clip (`SET/Name@hash12`). Otherwise it applies the file through the review tool's own ingest
// (`m3a review ingest`): its proposals only, into docs/REVIEW-PROPOSALS.md, each once; and prints what it wrote.
// --dry-run prints it and writes nothing. Exits 0 applied, 1 refused, 2 usage.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TIERS, type Library } from "../../packages/library/src/index.ts";
import { openLibrary } from "../../packages/library/src/node.ts";
import { DOCS, REVIEW_ID, type ReviewFile, type ReviewHost } from "../../packages/tools/src/intake/index.ts";
import { nodeReviewHost } from "../../packages/tools/src/node/intake.ts";
import { nodeHost } from "../../packages/tools/src/node.ts";
import { tools } from "../../packages/tools/src/index.ts";
import { ROOT } from "../run/cli.ts";

/** The repository the showcase's issues are opened on. */
export const REPO = "michaelcrosato/my-3danimations";
/** The most proposals one visitor's file may carry. */
export const MAX_PROPOSALS = 50;
/** The longest proposal a visitor's file may carry (characters). */
export const MAX_TEXT = 600;

/** The review file's JSON in `body`: the first fenced json block of an issue's body (CRLF made LF), or the whole text
 *  when it is JSON itself; null when there is neither. */
export function jsonIn(body: string): string | null {
  const text = body.replace(/\r\n?/g, "\n");
  if (/^\s*\{/.test(text)) return text.trim();
  const m = /^```json[ \t]*\n([\s\S]*?)\n```[ \t]*$/m.exec(text);
  return m ? m[1]!.trim() : null;
}

/** Why `json` is no visitor's feedback, or null when it is one: m3a.review/1, no decisions, at most MAX_PROPOSALS
 *  proposals, each a task of at most MAX_TEXT characters starting with a backticked ref of a clip `lib` has. */
export function refusal(json: string, lib: Pick<Library, "clip">): string | null {
  let r: Partial<ReviewFile>;
  try {
    r = JSON.parse(json) as Partial<ReviewFile>;
  } catch (err) {
    return `its json block doesn't parse: ${(err as Error).message}`;
  }
  if (!r || typeof r !== "object" || Array.isArray(r)) return "its json block isn't an object";
  if (r.schema !== REVIEW_ID) return `it is ${JSON.stringify(r.schema ?? null)}, not ${REVIEW_ID}`;
  if (!Array.isArray(r.decisions) || r.decisions.length) return `a visitor's file holds no decisions (it has ${Array.isArray(r.decisions) ? r.decisions.length : "no decisions list"}): only the owner decides, with m3a review approve or flag`;
  const proposals = r.proposals ?? [];
  if (!Array.isArray(proposals)) return "its proposals aren't a list";
  if (proposals.length > MAX_PROPOSALS) return `it has ${proposals.length} proposals; a visitor's file has at most ${MAX_PROPOSALS}`;
  for (const [i, p] of proposals.entries()) {
    if (p?.kind !== "task") return `proposal ${i + 1} is ${JSON.stringify(p?.kind ?? null)}, not a task: a visitor's file proposes tasks only`;
    const text = typeof p?.text === "string" ? p.text : "";
    if (text.length > MAX_TEXT) return `proposal ${i + 1} is ${text.length} characters; at most ${MAX_TEXT}`;
    const ref = /^`([A-Z][A-Z0-9_]*\/[A-Za-z0-9_]+)@([0-9a-f]{12,64})`/.exec(text);
    if (!ref) return `proposal ${i + 1} doesn't start with a clip's ref in backticks (\`SET/Name@hash12\`): ${JSON.stringify(text.slice(0, 60))}`;
    try {
      lib.clip(ref[1]!);
    } catch {
      return `proposal ${i + 1} names ${ref[1]}, which isn't a clip of the library`;
    }
  }
  return null;
}

/** An issue's body, by its number, through the GitHub CLI's REST call. */
export function issueBody(n: number, repo = REPO): string {
  return execFileSync("gh", ["api", `repos/${repo}/issues/${n}`, "--jq", ".body"], { encoding: "utf8" });
}

/** What applying a visitor's file did: the review tool's verdict, and the lines it added to the proposals doc. */
export interface Applied {
  verdict: string;
  added: string[];
}

/** Applies visitor file `json` (already passed `refusal`) in checkout `dir` through the review tool's ingest: its
 *  proposals into docs/REVIEW-PROPOSALS.md (`dry`: written nowhere). */
export async function applyFeedback(json: string, dir: string, dry: boolean): Promise<Applied> {
  const base = nodeReviewHost(dir), before = base.doc(DOCS.proposals) ?? "";
  let after = before;
  const host: ReviewHost = {
    ...base,
    // proposals are written to the doc in any working directory; a clip never is
    checkout: true,
    writeClips: () => {
      throw new Error("a visitor's feedback writes no clip");
    },
    writeDoc(path, text) {
      if (path !== DOCS.proposals) throw new Error(`a visitor's feedback writes only ${DOCS.proposals}, not ${path}`);
      after = text;
      if (!dry) base.writeDoc(path, text);
    },
  };
  const r = await tools.call("review", { do: "ingest", on: json }, { host: { ...nodeHost(dir), intake: () => host } });
  if (r.status !== "ok") throw new Error(r.verdict);
  const had = new Set(before.split("\n"));
  return { verdict: r.verdict, added: after.split("\n").filter((l) => l.trim() && !had.has(l)) };
}

/** The command: reads, checks and applies one visitor's feedback; the exit code. */
export async function main(argv: readonly string[], dir = ROOT, out: (line: string) => void = (l) => void process.stdout.write(`${l}\n`)): Promise<number> {
  const dry = argv.includes("--dry-run"), rest = argv.filter((a) => a !== "--dry-run");
  if (rest.length !== 1 || rest[0]!.startsWith("-")) {
    out("usage: npm run intake -- feedback <file | issue number> [--dry-run]");
    return 2;
  }
  const what = rest[0]!, n = /^#?(\d+)$/.exec(what)?.[1];
  let body: string;
  try {
    body = n ? issueBody(Number(n)) : readFileSync(resolve(process.cwd(), what), "utf8");
  } catch (err) {
    out(`intake feedback ${what}: FAIL, couldn't read it: ${(err as Error).message.split("\n")[0]}`);
    return 1;
  }
  const json = jsonIn(body), why = json === null ? "it holds no fenced json block" : refusal(json, openLibrary({ tiers: TIERS, warn: () => {} }));
  if (why) {
    out(`intake feedback ${what}: REFUSED, ${why}`);
    out("next: nothing was written; only a showcase's own file (m3a.review/1, proposals only) is taken");
    return 1;
  }
  try {
    const done = await applyFeedback(json!, dir, dry);
    out(`intake feedback ${what}: ${dry ? "DRY RUN" : "PASS"}, ${done.verdict}`);
    for (const l of done.added) out(`  ${dry ? "would add" : "added"}: ${l}`);
    if (!done.added.length) out("  nothing new: each proposal is in docs/REVIEW-PROPOSALS.md already, or there are none");
    out(`next: ${dry ? "run it without --dry-run to write them" : "the owner reads each task in docs/REVIEW-PROPOSALS.md and decides the clip with m3a review approve or flag"}`);
    return 0;
  } catch (err) {
    out(`intake feedback ${what}: FAIL, ${(err as Error).message}`);
    return 1;
  }
}
