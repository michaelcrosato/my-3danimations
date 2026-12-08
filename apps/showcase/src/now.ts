// "What the agent reads" (WP-F.24): beside the stage, what an agent reads of the clip playing, each a real reply of the
// page's tools: its catalog line (the set's catalog.tsv row, as search reads it), its timeline (describe), the sensors'
// verdict with its findings (metrics) and, in plain words, what it should show (the review cards' shows(), from its
// words and facts). A recipe's clip shows recipe.compile's reply in place of the catalog line; the live graph shows
// graph.validate's. A reply that comes after the stage moved on is dropped.
import type { registry } from "@m3a/tools";
import { source } from "../../gallery/src/library.ts";
import { NO_DESC, shows } from "../../gallery/src/review/shows.ts";
import { $, h, replyBox } from "./dom.ts";
import { showcaseLibrary } from "./library.ts";
import { t } from "./lines.ts";
import type { Playing } from "./show.ts";

/** Calls a tool on the page's registry. */
export type Call = (name: string, args: object) => Promise<registry.Reply>;

/** Catalog `tsv`'s row for clip `id` (its fields joined by tabs), or null. */
export function catalogRow(tsv: string, id: string): string | null {
  return tsv.split("\n").find((line) => line.startsWith(`${id}\t`)) ?? null;
}

/** The panel's replies, kept for the console handle: tool name to verdict. */
export const NOW: { replies: registry.Reply[] } = { replies: [] };

let asked = 0;

/** Fills the panel for what plays now: `made` is recipe.compile's reply for a recipe's clip. */
export async function renderNow(playing: Playing | null, call: Call, made: registry.Reply | null = null): Promise<void> {
  const mine = ++asked, body = $("now-body");
  if (!playing) return;
  body.replaceChildren(h("p", { class: "soft" }, t("now.reading")));
  const replies: registry.Reply[] = [];
  const parts: HTMLElement[] = [];
  if (playing.kind === "graph") {
    const v = await call("graph.validate", { graph: "demo/Showcase_Locomotion.json" });
    replies.push(v);
    parts.push(h("p", {}, t("now.graph")), replyBox(t("now.validate"), v, 3));
  } else {
    const target = playing.kind === "clip" ? playing.id : playing.path;
    const [d, m] = [await call("describe", { clip: target }), await call("metrics", { clip: target })];
    replies.push(d, m);
    if (playing.kind === "clip") {
      const set = playing.id.split("/")[0]!, row = catalogRow(source.read(set, "catalog.tsv"), playing.id);
      parts.push(h("div", { class: "reply", "data-tool": "catalog" }, h("p", { class: "label" }, t("now.catalog")), h("pre", { class: "row" }, (row ?? playing.id).replace(/\t/g, "  ·  "))));
    } else if (made) {
      replies.unshift(made);
      parts.push(h("p", {}, t("now.recipe")), replyBox(t("now.compiled"), made, 3));
    }
    parts.push(replyBox(t("now.describe"), d, 3), replyBox(t("now.metrics"), m, 6));
    if (playing.kind === "clip") {
      const s = shows(showcaseLibrary().clip(playing.id).clip);
      parts.push(h("div", { class: "reply", "data-tool": "shows" }, h("p", { class: "label" }, t("now.shows")), h("ul", {}, h("li", {}, s.desc ?? NO_DESC), h("li", {}, s.playing), h("li", {}, s.travel))));
    }
  }
  if (mine !== asked) return;
  NOW.replies = replies;
  body.replaceChildren(...parts);
}
