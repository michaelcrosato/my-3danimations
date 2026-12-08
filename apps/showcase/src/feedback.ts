// A visitor's verdicts and the feedback they send (WP-F.24), pure so its unit test runs it: on each clip the page
// shows, "looks right" or "looks off" with an optional note (at most 280 characters), kept in this browser's storage
// under an m3a: key; and the text that carries them to the owner: a title, a body with the lists in words, then a
// <details> holding the m3a.review/1 file `npm run intake -- feedback` reads. That file holds no decision, ever: a
// decision ingested writes the owner's review into the library (map-feedback-handoff), so each clip that looks off is a
// task proposal naming its ref (`SET/Name@hash12`, the motion hash `m3a review export` refs it by), and one that looks
// right stays in the words alone. A proposal reads `` `SET/Name@hash12` (a showcase visitor: looks off) ``, then ": "
// and the note when there is one: the one form the intake takes (tools/intake/feedback.ts), which makes the note inert
// in Markdown itself as it writes it, so the note goes as typed, cleaned as the intake requires (one line, no control
// or format character, no backtick). It goes as a link to a new GitHub issue (title and body only, under 6,000
// characters: a longer one says to paste the copied text) or copied.
import { NEW_ISSUE } from "./config.ts";

/** A visitor's verdict on one clip. */
export interface Mark {
  as: "right" | "off";
  note: string;
}

/** What the page keeps between visits: each clip's verdict with the motion hash it was made on. */
export type Saved = Record<string, Mark & { hash: string }>;

/** A clip the page shows: its id and its motion hash (64 hex). */
export interface Shown {
  id: string;
  hash: string;
}

/** The longest note a visitor may write. */
export const NOTE_MAX = 280;
/** The longest link to a new issue the page makes (GitHub answers 414 past about 8,000). */
export const URL_MAX = 6000;
/** Who the review file names. */
export const VISITOR = "a showcase visitor";
/** What a link too long to carry the text says in the new issue instead. */
export const TOO_LONG = "The feedback was too long for a link. Go back to the m3a showcase, press Copy, and paste the text here.";

/** A note as the text carries it: one line, no control or format characters (the intake refuses a note holding an ESC
 *  sequence, a bidi override or a zero-width mark) and no backticks (a ref's quotes), at most NOTE_MAX characters. */
export function cleanNote(note: string): string {
  return [...note.replace(/\p{Cf}/gu, "").replace(/[\p{Cc}\s]+/gu, " ").replace(/`/g, "'").trim()].slice(0, NOTE_MAX).join("").trim();
}

/** A clip's ref as the review queue writes it: its id and the first 12 hex digits of its motion hash. */
export const refOf = (s: Shown): string => `${s.id}@${s.hash.slice(0, 12)}`;

/** The verdicts kept in `text` (this browser's storage) still made on each clip's motion now; others dropped. */
export function restore(text: string | null, shown: readonly Shown[]): Record<string, Mark> {
  let saved: Saved = {};
  try {
    saved = JSON.parse(text ?? "{}") as Saved;
  } catch {
    // nothing kept
  }
  const out: Record<string, Mark> = {};
  for (const s of shown) {
    const m = saved && typeof saved === "object" ? saved[s.id] : undefined;
    if (m && m.hash === s.hash && (m.as === "right" || m.as === "off")) out[s.id] = { as: m.as, note: cleanNote(String(m.note ?? "")) };
  }
  return out;
}

/** What the page keeps: each verdict with its clip's motion hash. */
export function saved(marks: Readonly<Record<string, Mark>>, shown: readonly Shown[]): Saved {
  return Object.fromEntries(shown.filter((s) => marks[s.id]).map((s) => [s.id, { ...marks[s.id]!, hash: s.hash }]));
}

/** The review file a visitor sends: no decisions; a task proposal for each clip that looks off. */
export interface VisitorReview {
  schema: "m3a.review/1";
  by: string;
  date: string;
  decisions: [];
  proposals: { kind: "task"; text: string }[];
}

/** The feedback: its title, its body (words, then the review file in a code block) and the file itself. */
export function feedbackText(marks: Readonly<Record<string, Mark>>, shown: readonly Shown[], date: string, stamp: string): { title: string; body: string; review: VisitorReview } {
  const off = shown.filter((s) => marks[s.id]?.as === "off"), right = shown.filter((s) => marks[s.id]?.as === "right");
  const note = (s: Shown) => cleanNote(marks[s.id]!.note);
  const item = (s: Shown) => `- \`${s.id}\`${note(s) ? `: ${note(s).replace(/</g, "&lt;")}` : ""}`;
  const review: VisitorReview = {
    schema: "m3a.review/1", by: VISITOR, date, decisions: [],
    proposals: off.map((s) => ({ kind: "task", text: `\`${refOf(s)}\` (${VISITOR}: looks off)${note(s) ? `: ${note(s)}` : ""}` })),
  };
  const body = [
    "A visitor to the m3a showcase watched these clips and said how they look.",
    ...(off.length ? ["", "**Looks off**", ...off.map(item)] : []),
    ...(right.length ? ["", "**Looks right**", ...right.map(item)] : []),
    "",
    "<details><summary>For the owner's review queue (m3a.review/1: npm run intake -- feedback &lt;this issue's number&gt;)</summary>",
    "",
    "```json",
    JSON.stringify(review),
    "```",
    "",
    "</details>",
    "",
    `Sent from the m3a showcase (${stamp}).`,
  ].join("\n");
  return { title: `Showcase feedback: ${off.length} look off, ${right.length} look right`, body, review };
}

/** The link that opens a new issue with the feedback: whole when it fits in URL_MAX characters, else the title with a
 *  body saying to paste the copied text. */
export function issueLink(title: string, body: string): { url: string; whole: boolean } {
  const url = (b: string) => `${NEW_ISSUE}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`;
  const whole = url(body);
  return whole.length <= URL_MAX ? { url: whole, whole: true } : { url: url(TOO_LONG), whole: false };
}

/** Today on this device, YYYY-MM-DD. */
export function today(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
