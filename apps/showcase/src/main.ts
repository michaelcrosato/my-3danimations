// The showcase's page (WP-F.24): its words filled in the visitor's language, the stage (the gallery's Stage, orbit
// view: drag to turn) with its character picker, play and pause and the rate, and each section wired to it and to the
// page's own registry of m3a tools (the gallery's host over the cut library, game.json and the demo's documents among
// its files). It opens on game.json's first clip, then measures the cards and asks license.check for the credits in the
// background. It puts `window.__M3A_TOOLS__` (the registry's console handle) and `window.__m3a` (state, open, drive,
// trigger, frame and the rest, for a check or a curious visitor) on the page; `__m3a.ready` is true once the first clip
// plays, and `__m3a.error` says what stopped the page if it couldn't start.
import "./style.css";
import { VERSION, type graph as G } from "@m3a/core";
import { installConsole, type registry } from "@m3a/tools";
import { DOCS, SHOWN } from "virtual:m3a-showcase";
import { GalleryRegistry, galleryHost } from "../../gallery/src/host.ts";
import { Stage } from "../../gallery/src/stage.ts";
import { loadMarks, markPlaying, marks, measureCards, measured, renderCards } from "./best.ts";
import { CHARACTERS, DEFAULT_CHARACTER, GRAPH_PATH } from "./config.ts";
import { $, h, level } from "./dom.ts";
import { wireDrive } from "./drive-ui.ts";
import { showcaseLibrary } from "./library.ts";
import { fillPage, lang, t } from "./lines.ts";
import { NOW, renderNow, type Call } from "./now.ts";
import { recipeLevel, wireRecipe } from "./recipe.ts";
import { wireSearch } from "./search.ts";
import { Show } from "./show.ts";
import { renderCredits, wireUse } from "./use.ts";
import { wireVerdict } from "./verdict.ts";

type Win = { __m3a?: unknown };

async function main(): Promise<void> {
  fillPage();
  const stamp = `m3a ${VERSION} · ${__COMMIT__}`;
  $("stamp").textContent = stamp;
  const host = galleryHost({ libraryAt: showcaseLibrary });
  for (const [path, text] of Object.entries(DOCS)) host.files.set(path, text);
  const reg = new GalleryRegistry(host), tools = installConsole(reg, host);
  const call: Call = (name, args) => reg.call(name, args);
  const stage = await Stage.create($("stage"), new URLSearchParams(location.search).get("renderer") === "webgl2");
  stage.controls.enablePan = false;
  stage.setView("orbit");
  const show = new Show(stage, JSON.parse(DOCS[GRAPH_PATH]!) as G.Graph);

  // the bar under the stage
  const charSel = $<HTMLSelectElement>("char"), rate = $<HTMLInputElement>("rate");
  charSel.append(...CHARACTERS.map((c) => h("option", { value: c.id }, t(c.line))));
  charSel.value = DEFAULT_CHARACTER;
  charSel.addEventListener("change", () => void show.character(charSel.value));
  $("play").addEventListener("click", () => show.pause(!show.paused));
  rate.addEventListener("input", () => show.setRate(Number(rate.value)));
  addEventListener("keydown", (e) => {
    if (e.code !== "Space" || (e.target as HTMLElement).closest("input,select,textarea,button,a,summary,[tabindex]")) return;
    e.preventDefault();
    show.pause(!show.paused);
  });

  // the sections
  loadMarks(SHOWN);
  const verdict = wireVerdict(SHOWN, stamp, () => {});
  renderCards(SHOWN, (id) => void show.open(id), () => verdict.render());
  verdict.render();
  const drive = wireDrive(show, call);
  let made: registry.Reply | null = null, nowKey = "", nowDone: Promise<void> = Promise.resolve();
  const recipe = wireRecipe(show, call, host, (r) => {
    [made, nowKey] = [r, ""];
  });
  const search = wireSearch(call, (id) => void show.open(id));
  wireUse();

  // what the stage plays, said beside it and over it
  const hud = () => {
    const p = show.player, playing = show.playing, badge = $("hud-verdict");
    // the graph's states as the readout under its buttons says them
    $("playing").textContent = show.error ? `${t("error.title")}: ${show.error}` : p ? (p.kind === "graph" && $("d-state").textContent) || p.label() : t("stage.loading");
    const m = playing?.kind === "clip" ? measured.get(playing.id) ?? NOW.replies.find((r) => r.tool === "metrics") : null;
    const lvl = playing?.kind === "recipe" && made ? recipeLevel(made.verdict) : m ? level(m.verdict) : null;
    badge.hidden = !lvl;
    badge.className = `badge ${lvl ?? ""}`;
    badge.textContent = (lvl ?? "").toUpperCase();
  };
  show.listeners.push(() => {
    $("play").textContent = t(show.paused ? "stage.play" : "stage.pause");
    $("rate-out").textContent = `${show.rate}×`;
    rate.value = String(show.rate);
    if (show.stage.char) charSel.value = show.stage.char;
    $("notice").textContent = show.error ?? "";
    markPlaying(show.playing?.kind === "clip" ? show.playing.id : null);
    const key = JSON.stringify([show.playing, show.stage.char]);
    if (key !== nowKey && show.playing) {
      nowKey = key;
      nowDone = renderNow(show.playing, call, show.playing.kind === "recipe" ? made : null).then(hud);
    }
    hud();
  });

  // the first clip, then the frame loop
  await stage.setCharacter(DEFAULT_CHARACTER);
  if (!(await show.open(SHOWN[0]!.id))) throw new Error(show.error ?? `couldn't open ${SHOWN[0]!.id}`);
  let last = performance.now(), n = 0;
  const frame = (now: number) => {
    show.tick(Math.min(0.25, (now - last) / 1000));
    last = now;
    if (++n % 6 === 0) {
      drive.update();
      if (show.player?.kind === "graph") hud();
    }
    stage.render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  const state = () => ({ ...show.state(), lang, marks: JSON.parse(JSON.stringify(marks)) as unknown, now: NOW.replies.map((r) => ({ tool: r.tool, status: r.status, verdict: r.verdict })) });
  const handle = {
    ready: true,
    version: VERSION,
    stamp,
    shown: SHOWN.map((s) => ({ ...s })),
    state,
    /** Plays clip `id` (held at `t` seconds when given) and waits for the panel beside the stage. */
    open: async (id: string, opts: { t?: number } = {}) => {
      await show.open(id, opts.t);
      await nowDone;
      return state();
    },
    play: () => show.pause(false),
    pause: () => show.pause(true),
    character: async (id: string) => {
      await show.character(id);
      return state();
    },
    /** Sets a graph parameter (speed) as the slider does. */
    drive: async (param: string, value: number) => {
      const g = await show.drive();
      if (g && param === "speed") [g.target, $<HTMLInputElement>("d-speed").value] = [value, String(value)];
      return state();
    },
    /** Presses a trigger as its button does. */
    trigger: async (name: string) => {
      (await show.drive())?.trigger(name);
      return state();
    },
    reset: async () => {
      const g = await show.drive(true);
      if (g) [g.target, $<HTMLInputElement>("d-speed").value] = [0, "0"];
      return state();
    },
    hash: () => show.hash(),
    frame: (width?: number, height?: number) => show.frame(width, height),
    recipe: async (amount: number, play = true) => {
      const r = await recipe.compile(amount, play);
      await nowDone;
      return { status: r.status, verdict: r.verdict, level: recipeLevel(r.verdict) };
    },
    search: async (q: string) => ({ verdict: (await search.search(q)).verdict, rows: search.rows() }),
    feedback: () => verdict.render(),
    measured: () => Object.fromEntries([...measured].map(([id, r]) => [id, r.verdict])),
    checks: () => drive.checks(),
    tools,
  };
  (window as unknown as Win).__m3a = handle;

  // in the background: each card's verdict, then the credits (a failure said on the stage, and thrown)
  void (async () => {
    await measureCards(SHOWN, call);
    await renderCredits(call);
  })().catch((err: Error) => {
    $("notice").textContent = err.message;
    throw err;
  });
}

main().catch((err: Error) => {
  $("playing").textContent = `${t("error.title")}: ${err.message}`;
  $("notice").textContent = err.message;
  (window as unknown as Win).__m3a = { ready: false, error: err.message };
  throw err;
});
