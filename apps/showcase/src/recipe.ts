// "Push it until the sensors object" (WP-F.24): spec/recipes/Big_Walk.json (a 100STYLE walk with its upper body's
// swing made bigger) compiled by the page's recipe.compile at the slider's amount, 1 (the walk as captured) to 4, and
// its reply shown: the clip it made, measured by the sensors as it compiles (PASS at 1, FAIL at 4: the arm's twist
// flips). Moving the slider compiles again and plays the new clip on the stage; the first reply comes when the section
// first comes into view, without taking the stage.
import type { registry } from "@m3a/tools";
import type { GalleryHost } from "../../gallery/src/host.ts";
import { SPEC } from "../../gallery/src/library.ts";
import { RECIPE_PATH } from "./config.ts";
import { $, h, level, replyBox } from "./dom.ts";
import { clipFromText } from "./library.ts";
import { t } from "./lines.ts";
import type { Call } from "./now.ts";
import type { Show } from "./show.ts";

/** The recipe with its exaggerate steps' amount set to `amount`, as JSON text. */
export function recipeAt(text: string, amount: number): string {
  const r = JSON.parse(text) as { steps: { op: string; amount?: number }[] };
  for (const s of r.steps) if (s.op === "exaggerate") s.amount = amount;
  return JSON.stringify(r);
}

/** The sensors' level in a recipe.compile verdict (its "metrics PASS"), or null. */
export const recipeLevel = (verdict: string) => level(/metrics (PASS|WARN|FAIL)/.exec(verdict)?.[1] ?? "");

/** Wires the slider; gives what compiles at an amount (and plays the clip when `play`). */
export function wireRecipe(show: Show, call: Call, host: GalleryHost, made: (reply: registry.Reply) => void): { compile(amount: number, play: boolean): Promise<registry.Reply> } {
  const slider = $<HTMLInputElement>("r-amount"), out = $("r-out");
  let asked = 0;
  const compile = async (amount: number, play: boolean) => {
    const mine = ++asked;
    [slider.value, out.textContent] = [String(amount), `${amount}×`];
    $("r-reply").replaceChildren(h("p", { class: "soft" }, t("recipe.compiling")));
    const r = await call("recipe.compile", { recipe: recipeAt(SPEC[RECIPE_PATH]!, amount) }), path = (r.data as { path?: string } | null)?.path;
    if (mine !== asked) return r;
    const box = replyBox(t("recipe.reply", { amount }), r, 4), lvl = recipeLevel(r.verdict);
    box.dataset.level = lvl ?? "";
    box.dataset.amount = String(amount);
    $("r-reply").replaceChildren(box);
    if (play && path && host.files.has(path)) {
      const id = (r.data as { id?: string }).id ?? "RECIPES/Big_Walk";
      made(r);
      await show.openMade(id, path, clipFromText(host.files.get(path)!));
    }
    return r;
  };
  let wait: ReturnType<typeof setTimeout> | undefined;
  slider.addEventListener("input", () => {
    out.textContent = `${slider.value}×`;
    clearTimeout(wait);
    wait = setTimeout(() => void compile(Number(slider.value), true), 220);
  });
  $("r-play").addEventListener("click", () => void compile(Number(slider.value), true));
  new IntersectionObserver((seen, obs) => {
    if (seen.some((s) => s.isIntersecting)) {
      obs.disconnect();
      if (!asked) void compile(Number(slider.value), false);
    }
  }).observe($("recipe"));
  return { compile };
}
