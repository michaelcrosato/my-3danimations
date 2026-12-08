// "Find a clip the way an agent does" (WP-F.24): the page's search tool over the library it carries (the CC0 default
// pack whole, so a search finds what an agent's default library has), its rows as a table (the clip, whether it loops,
// its length, its speed on the reference body), each row's sensors' verdict measured one after another by the page's
// metrics tool, and a tap on a row playing it. Example searches are a tap away.
import type { registry } from "@m3a/tools";
import { QUERIES } from "./config.ts";
import { $, badge, breakable, breath, h, level } from "./dom.ts";
import { t } from "./lines.ts";
import type { Call } from "./now.ts";

/** A search row as the tool gives it. */
export interface Row {
  id: string;
  dur: number;
  loop: boolean;
  /** m/s on the reference body; null for a one-shot. */
  speed: number | null;
  desc: string;
}

/** The most rows a search shows. */
export const ROWS = 10;

/** Wires the form and the examples; gives what searches (and its last rows). */
export function wireSearch(call: Call, open: (id: string) => void): { search(q: string): Promise<registry.Reply>; rows(): Row[] } {
  const input = $<HTMLInputElement>("s-q");
  let asked = 0, last: Row[] = [];
  const search = async (q: string) => {
    const mine = ++asked;
    input.value = q;
    const r = await call("search", { query: q, limit: ROWS }), rows = ((r.data as { rows?: Row[] } | null)?.rows ?? []).slice(0, ROWS);
    if (mine !== asked) return r;
    last = rows;
    const th = (id: string, cls = "") => h("th", cls ? { class: cls } : {}, t(id));
    const table = h(
      "table",
      { class: "rows" },
      h("thead", {}, h("tr", {}, th("search.clip"), th("search.plays"), th("search.length", "num"), th("search.speed", "num"), th("search.sensors"))),
      h("tbody", {}, ...rows.map((x) => h("tr", { "data-clip": x.id, tabindex: "0" }, h("td", { class: "id" }, h("span", {}, h("b", {}, breakable(x.id)), h("br"), h("small", {}, x.desc))), h("td", {}, h("span", {}, t(x.loop ? "search.loop" : "search.once"))), h("td", { class: "num" }, h("span", {}, `${x.dur.toFixed(2)} s`)), h("td", { class: "num" }, h("span", {}, x.speed === null ? "–" : `${x.speed.toFixed(2)} m/s`)), h("td", { "data-verdict": "" }, h("span", {}, "…"))))),
    );
    $("s-reply").replaceChildren(h("p", { class: "verdict" }, r.verdict), table);
    for (const x of rows) {
      await breath();
      const m = await call("metrics", { clip: x.id });
      if (mine !== asked) return r;
      const cell = $("s-reply").querySelector<HTMLElement>(`tr[data-clip="${x.id}"] [data-verdict]`);
      if (cell) {
        cell.replaceChildren(h("span", {}, badge(level(m.verdict))));
        cell.dataset.verdict = m.verdict;
      }
    }
    return r;
  };
  $("s-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (q) void search(q);
  });
  $("s-examples").replaceChildren(...QUERIES.map((q) => h("button", { type: "button", "data-q": q }, q)));
  $("s-examples").addEventListener("click", (e) => {
    const q = (e.target as HTMLElement).closest<HTMLElement>("[data-q]")?.dataset.q;
    if (q) void search(q);
  });
  const pick = (e: Event) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("tr[data-clip]")?.dataset.clip;
    if (!id) return;
    for (const tr of Array.from($("s-reply").querySelectorAll("tr[data-clip]"))) tr.setAttribute("aria-current", String(tr.getAttribute("data-clip") === id));
    open(id);
  };
  $("s-reply").addEventListener("click", pick);
  $("s-reply").addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(e);
    }
  });
  return { search, rows: () => last.map((x) => ({ ...x })) };
}
