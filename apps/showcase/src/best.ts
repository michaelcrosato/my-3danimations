// "The best of the library" (WP-F.24): a card for each of game.json's twelve clips (the build checked each PASS or WARN
// by the sensors), Dance_Charleston first. A tap on a card plays its clip; its line says how it plays (from the
// catalog), its verdict is the page's own metrics reply, measured one card after another once the stage is up; under
// it the visitor's verdict, Looks right or Looks off, and a note, kept in this browser's storage (verdict.ts reads them).
import type { registry } from "@m3a/tools";
import { source } from "../../gallery/src/library.ts";
import { STORE_PREFIX } from "./config.ts";
import { $, badge, breakable, breath, h, level } from "./dom.ts";
import { NOTE_MAX, restore, saved, type Mark, type Shown } from "./feedback.ts";
import { t } from "./lines.ts";
import { catalogRow, type Call } from "./now.ts";

/** Where the verdicts are kept. */
export const VERDICTS_KEY = `${STORE_PREFIX}showcase/verdicts`;

/** The visitor's verdicts, by clip id. */
export const marks: Record<string, Mark> = {};
/** Each card's metrics reply, by clip id, once measured. */
export const measured = new Map<string, registry.Reply>();

/** Reads the kept verdicts (those still made on each clip's motion now). */
export function loadMarks(shown: readonly Shown[]): void {
  let text: string | null = null;
  try {
    text = localStorage.getItem(VERDICTS_KEY);
  } catch {
    // no storage: nothing kept
  }
  Object.assign(marks, restore(text, shown));
}

/** Keeps the verdicts (or forgets them, when there are none). */
export function keepMarks(shown: readonly Shown[]): void {
  try {
    if (Object.keys(marks).length) localStorage.setItem(VERDICTS_KEY, JSON.stringify(saved(marks, shown)));
    else localStorage.removeItem(VERDICTS_KEY);
  } catch {
    // no storage: the verdicts last this visit
  }
}

/** A clip's name in words ("Dance Charleston") and how it plays, from its catalog row. */
function about(id: string): { name: string; plays: string; desc: string } {
  const [, dur = "0", loop = "once", , , desc = ""] = (catalogRow(source.read(id.split("/")[0]!, "catalog.tsv"), id) ?? "").split("\t");
  const seconds = Number(dur).toFixed(2);
  return { name: id.split("/")[1]!.replace(/_/g, " "), plays: t(loop === "loop" ? "best.loops" : "best.once", { seconds }), desc };
}

/** Draws the cards; `open` plays a clip, `changed` hears a verdict change. */
export function renderCards(shown: readonly Shown[], open: (id: string) => void, changed: () => void): void {
  const cards = shown.map((s) => {
    const a = about(s.id), m = marks[s.id];
    const note = h("textarea", { maxlength: String(NOTE_MAX), rows: "2", "aria-label": t("best.note"), placeholder: t("best.note"), "data-note": s.id }) as HTMLTextAreaElement;
    note.value = m?.note ?? "";
    note.hidden = !m;
    const judge = (as: Mark["as"]) => h("button", { type: "button", "data-mark": as, "aria-pressed": String(m?.as === as) }, t(as === "right" ? "best.right" : "best.off"));
    return h(
      "article",
      { class: "card", "data-clip": s.id },
      h("button", { type: "button", class: "open", "data-open": s.id }, h("b", {}, a.name), h("span", {}, breakable(s.id), ` · ${a.plays}`)),
      h("p", { class: "desc" }, a.desc),
      h("p", { class: "measured", "data-verdict": "" }, t("best.measuring")),
      h("div", { class: "judge" }, judge("right"), judge("off")),
      note,
    );
  });
  const box = $("cards");
  box.replaceChildren(...cards);
  box.addEventListener("click", (e) => {
    const el = e.target as HTMLElement, card = el.closest<HTMLElement>("[data-clip]"), id = card?.dataset.clip;
    if (!card || !id) return;
    const mark = el.closest<HTMLElement>("[data-mark]")?.dataset.mark as Mark["as"] | undefined;
    if (el.closest("[data-open]")) open(id);
    else if (mark) {
      // a second press on the verdict given takes it back
      const area = card.querySelector<HTMLTextAreaElement>("textarea")!;
      if (marks[id]?.as === mark) delete marks[id];
      else marks[id] = { as: mark, note: area.value.slice(0, NOTE_MAX) };
      for (const b of Array.from(card.querySelectorAll<HTMLElement>("[data-mark]"))) b.setAttribute("aria-pressed", String(b.dataset.mark === marks[id]?.as));
      area.hidden = !marks[id];
      keepMarks(shown);
      changed();
    }
  });
  box.addEventListener("input", (e) => {
    const area = e.target as HTMLTextAreaElement, id = area.dataset.note;
    if (!id || !marks[id]) return;
    marks[id].note = area.value.slice(0, NOTE_MAX);
    keepMarks(shown);
    changed();
  });
}

/** Marks the card of the clip playing (none for another). */
export function markPlaying(id: string | null): void {
  for (const c of Array.from(document.querySelectorAll<HTMLElement>("#cards [data-clip]"))) c.setAttribute("aria-current", String(c.dataset.clip === id));
}

/** Measures each card's clip with the metrics tool, one after another, and shows its verdict. */
export async function measureCards(shown: readonly Shown[], call: Call): Promise<void> {
  for (const s of shown) {
    await breath();
    const r = await call("metrics", { clip: s.id }), el = document.querySelector<HTMLElement>(`#cards [data-clip="${s.id}"] [data-verdict]`);
    measured.set(s.id, r);
    if (el) {
      el.replaceChildren(badge(level(r.verdict)), " ", r.verdict.replace(/^metrics [^:]+: (PASS|WARN|FAIL),? ?/, ""));
      el.dataset.verdict = r.verdict;
    }
  }
}
