// The review and contributor pages' actions (PLAN.md WP-8.2b, DOCTRINE.md principle 2): each thing the pages do and
// the `m3a review` call (or the tool, or the command) that does the same without a display. The gallery's action list
// (../actions.ts) takes these in, and its e2e checks that every tool named here is in the registry.
import type { Action } from "../actions.ts";

/** Every action the review queue's page and the contributor page offer, in the order they show them. */
export const REVIEW_ACTIONS: readonly Action[] = [
  { action: "open the review queue (the newest committed batch of library clips the build carries, or ?queue=<gate>/<file>; bundled at build time when M3A_REVIEW_QUEUE asks; or a file given)", tool: "review", call: "m3a review export (writes check-output/review/queue.json); m3a review lists the same rows; the batches are bench/results/gates/<gate>/queue*.json" },
  { action: "read the guide: what a review is for, how agents choose clips, what Approve, Flag and a task: or threshold: note mean", tool: null, call: "apps/gallery/README.md, the review queue's guide (the same words)" },
  { action: "read what a row's clip should show: its description, loop or once, its length, which way and how fast it travels, its tags (what an agent reads)", tool: "show", call: "m3a show <the submission's clip file | the row's SET/Name> (its desc, tags, loop, length and facts: travel, speed; a cc-by or cmu clip: add its tier to \"tiers\" in game.json); m3a search <words> picks clips by them as an agent does" },
  { action: "play a row's clip, looping, in its card (gen-1, at its sheet's view)", tool: "film", call: "m3a film <the submission's clip file | the row's SET/Name> --frames 16 shows it moving (a cc-by or cmu clip: add its tier to \"tiers\" in game.json); m3a export <SET/Name> --character <file> --format glb writes it played" },
  { action: "open a row's clip in the gallery, in a new tab (a submission's: the clip it improves)", tool: null, call: "the gallery's own link for it, ?clip= and the clip's id (apps/gallery/README.md): slow motion, frame by frame, any view or character" },
  { action: "see a submission's or sampled clip's preview sheet", tool: "sheet", call: "m3a sheet <the submission's clip file | SET/Name> --frames 8" },
  { action: "read a row's numbers and the checker's report", tool: "review", call: "m3a review (each row's verdict and findings); check-output/review/queue.json has its metrics and report" },
  { action: "see how a submission parts from the clip it improves", tool: "diff", call: "m3a diff <SET/Name it improves> <the submission's clip file>" },
  { action: "adopt, archive or reject a submission, with a note", tool: "review", call: "m3a review adopt|archive|reject <s-...@hash> --note '<why>'" },
  { action: "approve or flag a sampled library clip, with a note", tool: "review", call: "m3a review approve|flag <SET/Name@hash> --note '<why>'" },
  { action: "decide a batch at once", tool: "review", call: "m3a review <verdict> <ref>,<ref>,... --note '<why>'" },
  { action: "export the review (the share sheet on a phone, a download on a desk)", tool: "review", call: "m3a review ingest <the review file> applies it (m3a.review/1)" },
  { action: "get or revoke a contributor key (once O8's intake Worker is deployed)", tool: null, call: "the intake Worker's GitHub sign-in and /keys, services/intake/src/worker.ts; until then agents submit to the local store, .cache/intake/" },
];
