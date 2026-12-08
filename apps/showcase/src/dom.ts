// Small DOM helpers for the showcase's sections (WP-F.24): an element with attributes and children, a tool's reply as
// a box (its verdict coloured by PASS, WARN or FAIL, and the lines kept), a verdict's level, and a copy to the
// clipboard that falls back to a selection where the clipboard API is refused.
import type { registry } from "@m3a/tools";

/** An element with attributes and children. */
export function h(tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string | null | undefined)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined) el.append(k);
  return el;
}

/** A clip id that may break after its slash and underscores (a narrow column wraps it there, not mid-word). */
export function breakable(id: string): DocumentFragment {
  const f = document.createDocumentFragment();
  for (const part of id.split(/(?<=[/_])/)) f.append(part, document.createElement("wbr"));
  f.lastChild?.remove();
  return f;
}

/** The element with id `id`. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** The sensors' level a verdict names (PASS, WARN or FAIL, the first one in it), or null. */
export function level(verdict: string): "pass" | "warn" | "fail" | null {
  const m = /\b(PASS|WARN|FAIL)\b/.exec(verdict);
  return m ? (m[1]!.toLowerCase() as "pass" | "warn" | "fail") : null;
}

/** A badge saying a level. */
export const badge = (lvl: string | null): HTMLElement => h("span", { class: `badge ${lvl ?? ""}` }, (lvl ?? "?").toUpperCase());

/** A tool's reply as a box: a label above, its verdict, and up to `lines` of its lines. */
export function replyBox(label: string, r: registry.Reply, lines = 4): HTMLElement {
  const shown = r.lines.slice(0, lines);
  return h("div", { class: `reply ${r.status}`, "data-tool": r.tool }, h("p", { class: "label" }, label), h("p", { class: `verdict ${level(r.verdict) ?? ""}` }, r.verdict), shown.length ? h("ul", {}, ...shown.map((l) => h("li", {}, l))) : null);
}

/** Waits a frame's time, so the stage draws between long tool calls. */
export const breath = (): Promise<void> => new Promise((r) => setTimeout(r, 16));

/** Copies `text` to the clipboard: the clipboard API, else a selected text area and the copy command. */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h("textarea", { readonly: "", style: "position:fixed;opacity:0;top:0;left:0" }) as HTMLTextAreaElement;
    area.value = text;
    document.body.append(area);
    area.select();
    let ok: boolean;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
