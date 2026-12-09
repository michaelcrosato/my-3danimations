// `npm run intake -- feedback <file | issue number> [--dry-run]` (WP-F.24): a showcase visitor's feedback into the
// owner's review queue. It reads a file, or a GitHub issue's body (`gh api repos/<repo>/issues/<n> --jq .body`, REST:
// GraphQL is refused in cloud sessions), its line ends made \n, and takes the fenced json block out of it (a file that
// is the JSON itself is read as it is). Anyone can open or edit such an issue, so this is the trust boundary: a
// visitor's file adds task proposals that read as a visitor's, and nothing else. It refuses, saying why, a block that
// isn't m3a.review/1, that holds any decision (a visitor's decision ingested would write the owner's review into a
// clip: map-feedback-handoff), more than 50 proposals, a proposal that isn't a task, one over 600 characters, one
// holding a control or format character, one not in the page's own form (a ref `SET/Name@hash12` in backticks, then
// "(a showcase visitor: looks off)", then optionally ": " and a note with no backtick), or one whose ref names no
// library clip. Otherwise it rebuilds the file (by a showcase visitor, undated so the review dates it today, no
// decisions, each proposal from its ref and its note, the note made inert in Markdown wherever the review's wrap puts
// its words) and applies that through the review tool's own ingest (`m3a review ingest`): its proposals only, into
// docs/REVIEW-PROPOSALS.md, each once; and prints what it wrote, each line's control and format characters shown as
// escapes. --dry-run prints it and writes nothing. Exits 0 applied, 1 refused, 2 usage.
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
/** The longest proposal a visitor's file may carry (characters, as the page counts its note's: code points). */
export const MAX_TEXT = 600;
/** Who a visitor's review is by, whatever its file says. */
export const VISITOR = "a showcase visitor";
/** What follows a clip's ref in each proposal the showcase writes (apps/showcase/src/feedback.ts). */
export const LABEL = `(${VISITOR}: looks off)`;
/** A visitor's proposal as the showcase writes it: a library clip's ref in backticks (`SET/Name@hash12`), LABEL, then
 *  optionally ": " and the visitor's note. */
const PROPOSAL = /^`([A-Z][A-Z0-9_]*\/[A-Za-z0-9_-]+)@([0-9a-f]{12})` \(a showcase visitor: looks off\)(?:: (.*\S))?$/su;
/** The control and format characters of `text`, as U+XXXX each once (an ESC sequence's, a bidi override, a zero-width
 *  mark: what moves, erases or hides a terminal's text). */
const hidden = (text: string) => [...new Set(text.match(/[\p{Cc}\p{Cf}]/gu) ?? [])].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);

/** A visitor's note made inert in Markdown wherever the review's wrap puts its words (any of them may open a line):
 *  one line, control and format characters dropped and backticks made ', `& < >` as entities, `\ * _ | [ ] ~ $ @`
 *  backslash-escaped, a `:` before a non-space escaped (no emoji, no scheme://) as is the dot of `www.` (no bare link),
 *  and a word that could open a block (`-`, `+`, `=` or `#` first, or a number then `.` or `)`) escaped. Rendered, it
 *  reads as typed: plain text in its one list item. */
export function inert(note: string): string {
  const word = (w: string) =>
    w
      .replace(/[\\*_|[\]~$@]/g, "\\$&")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/:(?=\S)/g, "\\:")
      .replace(/(www)\./gi, "$1\\.")
      .replace(/^[-+=#]/, "\\$&")
      .replace(/^(\d+)([.)])/, "$1\\$2");
  return note.replace(/\p{Cc}/gu, " ").replace(/\p{Cf}/gu, "").replace(/`/g, "'").split(/\s+/).filter(Boolean).map(word).join(" ");
}

/** `line` with its control and format characters (and line and paragraph separators) shown as `\u{...}`, so nothing a
 *  visitor's file holds can move, erase or hide what the terminal shows. */
export function shown(line: string): string {
  return line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
}

/** The review file's JSON in `body`: the first fenced json block of an issue's body (CRLF made LF), or the whole text
 *  when it is JSON itself; null when there is neither. */
export function jsonIn(body: string): string | null {
  const text = body.replace(/\r\n?/g, "\n");
  if (/^\s*\{/.test(text)) return text.trim();
  const m = /^```json[ \t]*\n([\s\S]*?)\n```[ \t]*$/m.exec(text);
  return m ? m[1]!.trim() : null;
}

/** Why `json` is no visitor's feedback, or null when it is one: m3a.review/1, no decisions, at most MAX_PROPOSALS
 *  proposals, each a task of at most MAX_TEXT characters with no control or format character, in the showcase's form
 *  (PROPOSAL, its note holding no backtick) and naming a clip `lib` has. */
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
    const size = [...text].length;
    if (size > MAX_TEXT) return `proposal ${i + 1} is ${size} characters; at most ${MAX_TEXT}`;
    const bad = hidden(text);
    if (bad.length) return `proposal ${i + 1} holds a control or format character (${bad.join(", ")}): a visitor's note is plain text on one line`;
    const ref = PROPOSAL.exec(text);
    if (!ref) return `proposal ${i + 1} isn't in the showcase's form (\`SET/Name@hash12\` ${LABEL}, then optionally ": " and a note): ${JSON.stringify(text.slice(0, 80))}`;
    if (ref[3]?.includes("`")) return `proposal ${i + 1}'s note holds a backtick; the showcase writes none`;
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

/** The review the intake applies for visitor file `json` (already passed `refusal`), whatever else the file says: by
 *  VISITOR, undated (the review dates it today), no decisions, and each proposal rebuilt from its ref and its note,
 *  the note made inert. */
export function rebuilt(json: string): ReviewFile {
  const proposals = ((JSON.parse(json) as Partial<ReviewFile>).proposals ?? []).map((p, i) => {
    const m = PROPOSAL.exec(typeof p?.text === "string" ? p.text : "");
    if (p?.kind !== "task" || !m) throw new Error(`proposal ${i + 1} isn't a visitor's task (refusal says why)`);
    const note = inert(m[3] ?? "");
    return { kind: "task" as const, text: `\`${m[1]}@${m[2]}\` ${LABEL}${note ? `: ${note}` : ""}` };
  });
  return { schema: REVIEW_ID, by: VISITOR, decisions: [], proposals };
}

/** Applies visitor file `json` (already passed `refusal`), rebuilt, in checkout `dir` through the review tool's
 *  ingest: its proposals into docs/REVIEW-PROPOSALS.md (`dry`: written nowhere). */
export async function applyFeedback(json: string, dir: string, dry: boolean): Promise<Applied> {
  // a visitor's file decides nothing, so no store is read: the local one, whatever the shell's M3A_INTAKE_* say
  const base = nodeReviewHost(dir, { env: {} }), before = base.doc(DOCS.proposals) ?? "";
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
  const r = await tools.call("review", { do: "ingest", on: JSON.stringify(rebuilt(json)) }, { host: { ...nodeHost(dir), intake: () => host } });
  if (r.status !== "ok") throw new Error(r.verdict);
  const had = new Set(before.split("\n"));
  return { verdict: r.verdict, added: after.split("\n").filter((l) => l.trim() && !had.has(l)) };
}

/** The command: reads, checks and applies one visitor's feedback; the exit code. Every line it prints goes through
 *  `shown`, since its reasons and the lines it added quote the visitor's file. */
export async function main(argv: readonly string[], dir = ROOT, write: (line: string) => void = (l) => void process.stdout.write(`${l}\n`)): Promise<number> {
  const out = (line: string) => write(shown(line));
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
