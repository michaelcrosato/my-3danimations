// "Drive it" (WP-F.24): the demo graph's input as buttons, as a game's player gives it. The slider sets speed (0
// stands, 0.9 walks, 1.9 runs: the blend's points), the buttons press its triggers (jump, punch, wave, hit, die) and
// "Start again" restarts the graph. Beside them, read every few frames, the state each layer is in, the clips playing
// with their weights, and the list of what happened (drive.ts); below, what the agent's tools said of the graph before
// it shipped: graph.validate's reply, and graph.sim's run of the 15 s script that presses the same buttons (its states,
// events, hit windows and the sensors' verdict), both asked when the section first comes into view.
import { GRAPH_PATH, SCRIPT_PATH } from "./config.ts";
import { $, h, replyBox } from "./dom.ts";
import { LiveGraph, type Happened } from "./drive.ts";
import { t } from "./lines.ts";
import type { Call } from "./now.ts";
import type { Show } from "./show.ts";

/** A layer's name as the page says it. */
const layerName = (layer: string) => (layer === "base" || layer === "upper" ? t(`drive.layer_${layer}`) : layer);

/** One thing that happened, in words. */
export function said(x: Happened): string {
  const layer = layerName(x.layer);
  if (x.what === "enter") return t("drive.enter", { layer, state: x.name });
  if (x.what === "plays") return t("drive.plays", { layer, clip: x.name });
  if (x.what === "strike") return t("drive.strike", { layer, clip: x.name });
  return t("drive.event", { layer, name: x.name });
}

/** Wires the section to the stage; gives what the frame loop calls to redraw its readout and what runs the checks. */
export function wireDrive(show: Show, call: Call): { update(): void; checks(): Promise<void>; sim(): Promise<void> } {
  const speed = $<HTMLInputElement>("d-speed");
  const live = async (fresh = false) => show.drive(fresh);
  speed.addEventListener("input", async () => {
    const g = await live();
    if (g) g.target = Number(speed.value);
  });
  $("d-buttons").addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b) return;
    if (b.id === "d-reset") {
      const g = await live(true);
      if (g) g.target = Number((speed.value = "0"));
      return;
    }
    const g = await live();
    if (g) {
      g.target = Number(speed.value);
      g.trigger(b.dataset.trigger!);
    }
  });

  let shown = "";
  const update = () => {
    const g = show.player instanceof LiveGraph ? show.player : null;
    if (!g) return;
    $("d-state").textContent = g.states().map((s) => `${layerName(s.layer)}: ${s.state}`).join(" · ");
    $("d-clips").textContent = g.playing().map((p) => `${p.clip} ${Math.round(p.weight * 100)}%`).join(" · ") || "–";
    const key = `${g.happened.length}:${g.happened.at(-1)?.t ?? ""}:${g.happened[0]?.t ?? ""}`;
    if (key === shown) return;
    shown = key;
    $("d-log").replaceChildren(...[...g.happened].reverse().map((x) => h("li", { class: x.what }, h("span", { class: "t" }, `${x.t.toFixed(2)} s`), said(x))));
  };

  let checked: Promise<void> | null = null;
  const sim = async () => {
    const b = $<HTMLButtonElement>("d-sim");
    b.disabled = true;
    b.textContent = t("drive.running");
    try {
      const r = await call("graph.sim", { graph: GRAPH_PATH, script: SCRIPT_PATH, character: show.stage.char ?? "gen-1" });
      $("d-sim-reply").replaceChildren(replyBox(t("drive.sim_label", { character: show.stage.char ?? "gen-1" }), r, 3));
    } finally {
      b.disabled = false;
      b.textContent = t("drive.sim_again");
    }
  };
  const checks = () =>
    (checked ??= (async () => {
      $("d-checks").replaceChildren(replyBox(t("drive.validate_label"), await call("graph.validate", { graph: GRAPH_PATH }), 2));
      await sim();
    })());
  $("d-sim").addEventListener("click", () => void sim());
  new IntersectionObserver((seen, obs) => {
    if (seen.some((s) => s.isIntersecting)) {
      obs.disconnect();
      void checks();
    }
  }).observe($("drive"));
  return { update, checks, sim };
}
