// "Use it with your agent" and the footer (WP-F.24): the repository and llms.txt links with copy buttons (and the
// prompt to paste), and the credits a game owes for the clips this page shows, as the page's license.check gives them
// on game.json's clips (100STYLE's CC BY 4.0 credit among them), shown as a game would show them.
import type { registry } from "@m3a/tools";
import { LLMS_TXT, REPO } from "./config.ts";
import { $, copy, h } from "./dom.ts";
import { t } from "./lines.ts";
import type { Call } from "./now.ts";

/** Fills the links and wires every copy button (each copies the text of the element its data-copy names). */
export function wireUse(): void {
  $("u-repo").textContent = REPO;
  $("u-llms").textContent = LLMS_TXT;
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>("[data-copy]"))) {
    b.addEventListener("click", async () => {
      const ok = await copy($(b.dataset.copy!).textContent ?? "");
      b.textContent = ok ? t("use.copied") : t("verdict.uncopied");
      setTimeout(() => (b.textContent = t("use.copy")), 1600);
    });
  }
}

/** A credit as license.check gives it. */
interface Credit {
  title: string;
  licenses: string[];
  credit: string;
}

/** The credits from the page's license.check on game.json's clips. */
export async function renderCredits(call: Call): Promise<registry.Reply> {
  const r = await call("license.check", {}), credits = (r.data as { credits?: Credit[] } | null)?.credits ?? [];
  const list = $("credits");
  list.replaceChildren(...credits.map((c) => h("li", {}, h("b", {}, c.title), ` (${c.licenses.join(", ")}): ${c.credit}`)));
  list.dataset.verdict = r.verdict;
  return r;
}
