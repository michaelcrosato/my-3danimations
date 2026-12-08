// "Your verdict" (WP-F.24): the visitor's marks on the cards as the feedback they send (feedback.ts): how many they
// marked, the text it sends (shown in full), a link that opens a new issue with it on GitHub (in a new tab: 52in1 runs
// the page in a frame), a button that copies it, and one that forgets the marks (only the page's own key: the
// origin's storage is shared). It says where the feedback goes (the owner's review queue) and that the hub's thumbs
// rate the tool itself.
import { keepMarks, marks } from "./best.ts";
import { $, copy } from "./dom.ts";
import { feedbackText, issueLink, today, type Shown } from "./feedback.ts";
import { t } from "./lines.ts";

/** The feedback as the section shows it now. */
export interface Sent {
  title: string;
  body: string;
  url: string;
  whole: boolean;
  review: ReturnType<typeof feedbackText>["review"];
}

/** Wires the section; gives what redraws it (after a mark changes) and the feedback it would send. */
export function wireVerdict(shown: readonly Shown[], stamp: string, cleared: () => void): { render(): Sent } {
  const render = (): Sent => {
    const f = feedbackText(marks, shown, today(), stamp), link = issueLink(f.title, f.body);
    const off = shown.filter((s) => marks[s.id]?.as === "off").length, right = shown.filter((s) => marks[s.id]?.as === "right").length;
    $("v-count").textContent = off + right ? t("verdict.count", { count: off + right, off, right }) : t("verdict.none");
    // nothing marked, nothing to send: the link waits for a mark
    const a = $<HTMLAnchorElement>("v-open");
    a.href = link.url;
    a.dataset.whole = String(link.whole);
    a.setAttribute("aria-disabled", String(off + right === 0));
    $("v-text").textContent = `${f.title}\n\n${f.body}`;
    $("v-status").textContent = link.whole ? "" : t("verdict.long");
    return { ...f, ...link };
  };
  $("v-copy").addEventListener("click", async () => {
    const f = render();
    $("v-status").textContent = (await copy(f.body)) ? t("verdict.copied") : t("verdict.uncopied");
  });
  $("v-clear").addEventListener("click", () => {
    for (const id of Object.keys(marks)) delete marks[id];
    keepMarks(shown);
    for (const b of Array.from(document.querySelectorAll<HTMLElement>("#cards [data-mark]"))) b.setAttribute("aria-pressed", "false");
    for (const area of Array.from(document.querySelectorAll<HTMLTextAreaElement>("#cards textarea"))) [area.value, area.hidden] = ["", true];
    cleared();
    render();
  });
  return { render };
}
