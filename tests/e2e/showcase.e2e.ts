// e2e `showcase` (WP-F.24): the showcase built by Vite into .cache/showcase-site and served as 52in1's catalogue
// serves a game, under /games/m3a-test/ alone (anything else 404s), opened headless on WebGL 2 at a phone's viewport
// (390x844, touch) and on desks (1600x900, then 1200x900 and 2100x900 by resizing). No console error or page error, and
// every request the page makes stays under its folder; the folder holds the catalogue's limits (at most 100 files, none
// over 25 MiB, 95 MiB in all, no .glb). The stamp is there. Each of game.json's twelve clips draws a character, its
// pose at a held moment hashes as Node's, and its metrics and describe verdicts (the panel's and its card's) are Node's;
// license.check passes with 100STYLE's credit, as in Node, its source and its license linked in a new tab and what m3a
// changed said; the bundle keeps three.js's MIT notice. The graph walks, runs, jumps and jabs from the page's own
// buttons and slider, the floor following the character in whole metres, and its checks reply as Node's; the recipe passes at 1 and fails at 4, as in Node; a search row
// plays on a tap; the feedback holds no decision, its link stays under 6,000 characters and opens a new tab, and the
// marks come back after a reload under the page's m3a: key. The page follows ?lang= (a test language) and resizes,
// and an exported GLB reads back whole (the host keeps a tool's binary file as its bytes).
// Screenshots go to check-output/showcase/, never committed. Node reads the app's files, never imports them.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, relative } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "vite";
import { Animator, playable, VERSION } from "../../packages/core/src/index.ts";
import { TIERS } from "../../packages/library/src/index.ts";
import { openLibrary } from "../../packages/library/src/node.ts";
import { poseHash } from "../../packages/three/src/capture/index.ts";
import { attach, bind } from "../../packages/three/src/index.ts";
import { character, loadGlb, variant } from "../../packages/three/test-characters/index.ts";
import { tools } from "../../packages/tools/src/index.ts";
import { nodeHost } from "../../packages/tools/src/node.ts";

const ROOT = join(import.meta.dirname, "../.."), APP = join(ROOT, "apps/showcase"), SITE = join(ROOT, ".cache/showcase-site"), OUT = join(ROOT, "check-output/showcase");
const ORIGIN = "http://localhost:4178", PREFIX = "/games/m3a-test/";
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const GAME = JSON.parse(readFileSync(join(APP, "game.json"), "utf8")) as { tiers: string[]; clips: string[] };
const lib = openLibrary({ tiers: TIERS, warn: () => {} });
// Node's replies on the app's own files and game.json's tiers, writing nothing
const host = { ...nodeHost(APP), write: (p: string) => p, image: () => ({ path: null, png: null }) };
const node = (name: string, args: object) => tools.call(name, args, { host });

type Reply = { tool: string; status: string; verdict: string };
type State = {
  playing: { kind: string; id: string; label: string; time: number; dur?: number; loop?: boolean } | null; paused: boolean; character: string; error: string | null; backend: string;
  drive: { states: { layer: string; state: string }[]; playing: { layer: string; clip: string; weight: number }[]; happened: { t: number; layer: string; what: string; name: string }[] } | null;
  now: Reply[]; marks: Record<string, { as: string; note: string }>; lang: string;
};
type Handle = {
  ready: boolean; error?: string; stamp: string; version: string; state(): State; open(id: string, o?: { t?: number }): Promise<State>; hash(): string; frame(): Promise<{ lit: number; backend: string }>;
  drive(p: string, v: number): Promise<State>; trigger(n: string): Promise<State>; reset(): Promise<State>; checks(): Promise<void>; recipe(a: number, play?: boolean): Promise<{ status: string; verdict: string; level: string | null }>;
  search(q: string): Promise<{ verdict: string; rows: { id: string }[] }>; feedback(): { title: string; body: string; url: string; whole: boolean; review: { decisions: unknown[]; proposals: { kind: string; text: string }[] } };
  measured(): Record<string, string>;
};
type Win = { __m3a: Handle };

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  await build({ configFile: join(APP, "vite.config.ts"), build: { outDir: SITE, emptyOutDir: true }, logLevel: "error" });
});

/** What went wrong on the page (console errors, page errors) and every request it made. */
interface Watch {
  errors: string[];
  requests: string[];
}

/** Serves the site under PREFIX alone and opens it on WebGL 2 (with `query`), waiting for the handle. */
async function visit(page: Page, query = ""): Promise<Watch> {
  const w: Watch = { errors: [], requests: [] };
  page.on("console", (m) => void (m.type() === "error" && w.errors.push(m.text())));
  page.on("pageerror", (e) => void w.errors.push(String(e)));
  page.on("request", (r) => void w.requests.push(r.url()));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url()), path = normalize(decodeURIComponent(url.pathname));
    if (url.origin !== ORIGIN || !path.startsWith(PREFIX)) return route.fulfill({ status: 404, body: "not found" });
    const file = join(SITE, path.slice(PREFIX.length) || "index.html");
    if (!file.startsWith(SITE) || !existsSync(file) || statSync(file).isDirectory()) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({ contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
  await page.goto(`${ORIGIN}${PREFIX}?renderer=webgl2${query}`);
  await page.waitForFunction(() => (window as unknown as { __m3a?: { ready?: boolean } }).__m3a?.ready !== undefined, undefined, { timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as Win).__m3a.error), w.errors.join("\n")).toBeUndefined();
  return w;
}

/** Waits for the cards' verdicts and the credits (the page's background work). */
const settled = (page: Page) => page.waitForFunction(() => document.querySelector("#credits li") && !document.querySelector("#cards [data-verdict='']"), undefined, { timeout: 120_000 });

/** Every request stayed under the page's folder (data: and blob: URLs are the page's own). */
function sameFolder(w: Watch): void {
  expect(w.requests.filter((u) => !u.startsWith(`${ORIGIN}${PREFIX}`) && !/^(data|blob):/.test(u))).toEqual([]);
  expect(w.errors).toEqual([]);
}

/** The bones' hash Node gives for clip `id` at time t on gen-1, posed as the page's clip player poses it. */
async function nodeHash(id: string, t: number): Promise<string> {
  const bound = bind((await loadGlb(character(variant(1)).glb, { textures: false })).scene), { clip, rest } = lib.clip(id);
  const a = new Animator(bound.core).layer("base", { clip: playable(clip, rest), time: 0 });
  a.layer("base", { time: t });
  attach(a, bound).apply();
  return poseHash(bound.bones);
}

/** Big_Walk's recipe with its exaggerate amount set, as the page compiles it. */
function bigWalk(amount: number): string {
  const r = JSON.parse(readFileSync(join(ROOT, "spec/recipes/Big_Walk.json"), "utf8")) as { steps: { op: string; amount?: number }[] };
  for (const s of r.steps) if (s.op === "exaggerate") s.amount = amount;
  return JSON.stringify(r);
}

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("showcase: the twelve clips as Node poses and measures them, the graph driven, the recipe pushed, a search played, feedback sent", async ({ page }) => {
    test.setTimeout(300_000);
    // the folder, as the catalogue limits it
    const files = readdirSync(SITE, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => ({ path: relative(SITE, join(e.parentPath, e.name)), bytes: statSync(join(e.parentPath, e.name)).size }));
    expect(files.length).toBeLessThanOrEqual(100);
    expect(files.filter((f) => f.bytes > 25 * 1024 * 1024 || f.path.endsWith(".glb"))).toEqual([]);
    expect(files.reduce((n, f) => n + f.bytes, 0)).toBeLessThanOrEqual(95 * 1024 * 1024);

    const w = await visit(page);
    const h = <T>(f: (m: Handle) => T | Promise<T>) => page.evaluate(`(${f.toString()})(window.__m3a)`) as Promise<T>;
    await expect(page.locator("#stamp")).toHaveText(new RegExp(`^m3a ${VERSION.replace(/\./g, "\\.")} · [0-9a-f]{7,}$`));
    expect(await h((m) => [m.version, m.state().playing?.id, m.state().backend, m.state().lang])).toEqual([VERSION, GAME.clips[0], "webgl2", "en"]);
    await settled(page);
    await page.screenshot({ path: join(OUT, "phone-top.png") });
    // no wider than the phone
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // each clip: drawn, posed at a held moment as Node poses it, measured and described as in Node (panel and card)
    const measured = await h((m) => m.measured());
    for (const id of GAME.clips) {
      const dur = lib.clip(id).clip.dur, t = Math.round(dur * 0.37 * 1000) / 1000;
      const s = await page.evaluate(([clip, at]) => (window as unknown as Win).__m3a.open(clip as string, { t: at as number }), [id, t] as const);
      expect([s.error, s.playing?.id, s.playing?.time, s.paused], id).toEqual([null, id, t, true]);
      expect(await h((m) => m.hash()), id).toBe(await nodeHash(id, t));
      expect((await h((m) => m.frame())).lit, id).toBeGreaterThan(200);
      const [d, m] = [await node("describe", { clip: id }), await node("metrics", { clip: id })];
      expect(s.now.map((r) => r.verdict), id).toEqual([d.verdict, m.verdict]);
      expect(measured[id], id).toBe(m.verdict);
      expect(m.verdict, id).toMatch(/: (PASS|WARN)/);
    }
    await page.screenshot({ path: join(OUT, "phone-clip.png") });

    // the credits: license.check on game.json's clips, as in Node, with 100STYLE's
    const lc = await node("license.check", {});
    expect(lc.verdict).toMatch(/PASS/);
    expect(await page.locator("#credits").getAttribute("data-verdict")).toBe(lc.verdict);
    await expect(page.locator("#credits")).toContainText("100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.");
    // each CC BY credit (walks, runs) links its source and its license in a new tab and says what m3a changed (§3(a)(1))
    const links = await page.locator("#credits a").evaluateAll((as) => as.map((a) => [a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel")]));
    const by = [["https://zenodo.org/records/8127870", "_blank", "noopener"], ["https://creativecommons.org/licenses/by/4.0/", "_blank", "noopener"]];
    expect(links).toEqual([...by, ...by]);
    await expect(page.locator("#credits li").first()).toContainText("Changed by m3a: cut into clips, each loop to one cycle, and retargeted to the humanoid profile.");
    // three.js's MIT notice ships with its code (the minifier keeps legal comments)
    expect(files.filter((f) => f.path.endsWith(".js") && readFileSync(join(SITE, f.path), "utf8").includes("Copyright 2010-2025 Three.js Authors")).length).toBeGreaterThan(0);

    // the graph from the page's own slider and buttons: walks, runs, jumps, jabs; its checks as Node's
    await page.locator("#drive").scrollIntoViewIfNeeded();
    const top = (clip: string) => page.waitForFunction((c) => (window as unknown as Win).__m3a.state().drive?.playing.find((p) => p.layer === "base")?.clip === c, clip, { timeout: 20_000 });
    const state = (layer: string, name: string) => page.waitForFunction(([l, n]) => (window as unknown as Win).__m3a.state().drive?.states.some((s) => s.layer === l && s.state === n), [layer, name], { timeout: 20_000 });
    await page.locator("#d-speed").fill("0.9");
    await top("STYLE100/Neutral_Walk");
    await page.locator("#d-speed").fill("1.9");
    await top("STYLE100_RUN/Neutral_Run");
    await page.tap('[data-trigger="jump"]');
    await state("base", "jump");
    await state("base", "move");
    await page.tap('[data-trigger="punch"]');
    await state("upper", "jab");
    await page.screenshot({ path: join(OUT, "phone-drive.png") });
    // the floor and its grid under the character, in whole metres, however far it ran
    const at = await page.evaluate(() => ((window as unknown as { __m3a: { state(): { at: { x: number; z: number; floor: number[]; grid: number[] } } } }).__m3a.state().at));
    expect(Math.hypot(at.x, at.z)).toBeGreaterThan(1);
    expect(at.floor).not.toEqual([0, 0]);
    expect([at.floor, at.grid]).toEqual([[Math.round(at.x), Math.round(at.z)], [Math.round(at.x), Math.round(at.z)]]);
    const happened = (await h((m) => m.state().drive!.happened)).map((x) => `${x.layer} ${x.what} ${x.name}`);
    for (const x of ["base plays STYLE100/Neutral_Walk", "base plays STYLE100_RUN/Neutral_Run", "base enter jump", "upper enter jab"]) expect(happened, x).toContain(x);
    await h((m) => m.checks());
    const [v, sim] = [await node("graph.validate", { graph: "demo/Showcase_Locomotion.json" }), await node("graph.sim", { graph: "demo/Showcase_Locomotion.json", script: "demo/Showcase_Run.json", character: "gen-1" })];
    await expect(page.locator("#d-checks .verdict")).toHaveText(v.verdict);
    await expect(page.locator("#d-sim-reply .verdict")).toHaveText(sim.verdict);
    expect(sim.verdict).toMatch(/0 hit windows; sensors PASS/);
    expect((await h((m) => m.reset())).drive!.states).toEqual([{ layer: "base", state: "idle" }, { layer: "upper", state: "none" }]);

    // the recipe: PASS at 1, FAIL at 4, as Node compiles it
    for (const [amount, level] of [[1, "pass"], [4, "fail"]] as const) {
      const r = await page.evaluate((a) => (window as unknown as Win).__m3a.recipe(a), amount);
      expect([r.level, r.verdict]).toEqual([level, (await node("recipe.compile", { recipe: bigWalk(amount) })).verdict]);
      expect((await h((m) => m.state().playing))?.kind).toBe("recipe");
    }
    await page.locator("#recipe").scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(OUT, "phone-recipe.png") });

    // a search: an example tapped, a row tapped plays it
    await page.locator("#search").scrollIntoViewIfNeeded();
    await page.tap('#s-examples [data-q="sneaking walk"]');
    await page.waitForFunction(() => document.querySelectorAll("#s-reply tr[data-clip]").length > 3 && document.querySelector("#s-reply tr[data-clip] [data-verdict^='metrics']"), undefined, { timeout: 60_000 });
    const row = page.locator("#s-reply tr[data-clip]").nth(1), rowId = await row.getAttribute("data-clip");
    await row.tap();
    await page.waitForFunction((id) => (window as unknown as Win).__m3a.state().playing?.id === id, rowId, { timeout: 20_000 });
    expect((await h((m) => m.frame())).lit).toBeGreaterThan(200);
    await page.screenshot({ path: join(OUT, "phone-search.png") });

    // the feedback: no decision, a task for the clip that looks off, a link under 6,000 characters in a new tab
    const off = page.locator('#cards [data-clip="MESH2MOTION/Jump_2"]');
    await off.locator('[data-mark="off"]').tap();
    await off.locator("textarea").fill("the landing looks floaty");
    await page.locator('#cards [data-clip="MESH2MOTION/Dance_Charleston"] [data-mark="right"]').tap();
    const f = await h((m) => m.feedback());
    expect([f.title, f.review.decisions, f.review.proposals.length, f.whole]).toEqual(["Showcase feedback: 1 look off, 1 look right", [], 1, true]);
    expect(f.review.proposals[0]!.text).toMatch(/^`MESH2MOTION\/Jump_2@[0-9a-f]{12}` \(a showcase visitor: looks off\): the landing looks floaty$/);
    expect(f.url.length).toBeLessThan(6000);
    expect(f.url).toMatch(/^https:\/\/github\.com\/michaelcrosato\/my-3danimations\/issues\/new\?title=/);
    expect(f.url).not.toContain("labels=");
    const link = page.locator("#v-open");
    expect([await link.getAttribute("href"), await link.getAttribute("target"), await link.getAttribute("rel")]).toEqual([f.url, "_blank", "noopener"]);
    await page.locator("#verdict").scrollIntoViewIfNeeded();
    await page.locator("#v-details summary").tap();
    await page.screenshot({ path: join(OUT, "phone-verdict.png") });
    // every link out opens a new tab
    expect(await page.evaluate(() => Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href^='http']")).filter((a) => a.target !== "_blank" || a.rel !== "noopener").map((a) => a.href))).toEqual([]);
    sameFolder(w);

    // the marks, kept under the page's own key, come back after a reload
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => !k.startsWith("m3a:")))).toEqual([]);
    await page.reload();
    await page.waitForFunction(() => (window as unknown as { __m3a?: { ready?: boolean } }).__m3a?.ready === true, undefined, { timeout: 60_000 });
    expect(await h((m) => m.state().marks)).toEqual({ "MESH2MOTION/Jump_2": { as: "off", note: "the landing looks floaty" }, "MESH2MOTION/Dance_Charleston": { as: "right", note: "" } });
    await page.evaluate(() => document.getElementById("v-clear")!.click());
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
    sameFolder(w);
  });
});

test.describe("desk", () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  test("showcase: fills a desk's window and follows its resizes; speaks a test language", async ({ page }) => {
    test.setTimeout(180_000);
    const w = await visit(page);
    await settled(page);
    const fit = () => page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, canvas: document.querySelector("#stage canvas")!.getBoundingClientRect().width, stage: document.getElementById("stage")!.getBoundingClientRect().width, height: document.getElementById("stage-col")!.getBoundingClientRect().height }));
    for (const [width, height] of [[1600, 900], [1200, 900], [2100, 900]] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      const got = await fit();
      expect(got.over, `${width}`).toBeLessThanOrEqual(0);
      expect(Math.abs(got.canvas - got.stage), `${width}`).toBeLessThan(2);
      expect(got.height, `${width}`).toBe(height);
      expect((await page.evaluate(() => (window as unknown as Win).__m3a.frame())).lit, `${width}`).toBeGreaterThan(200);
      await page.screenshot({ path: join(OUT, `desk-${width}x${height}.png`) });
    }
    // the host keeps a binary file a tool writes as its bytes: an exported GLB reads back as the character it was
    const back = await page.evaluate(async () => {
      const t = (window as unknown as { __M3A_TOOLS__: { call(n: string, a: object): Promise<{ status: string; verdict: string; data: { file?: string; bytes?: number } | null }> } }).__M3A_TOOLS__;
      const out = await t.call("export", { clip: "MESH2MOTION/Idle_A", character: "gen-1", format: "glb" });
      return [out.status, out.data?.bytes, (await t.call("retarget.inspect", { character: out.data!.file! })).verdict];
    });
    expect(back[0]).toBe("ok");
    expect(back[1]).toBeGreaterThan(10_000);
    expect(back[2]).toMatch(/: 21 bones by name .*15 of 15 required/);
    sameFolder(w);
    // ?lang= picks a test language: its lines, its <html lang>
    const x = await visit(page, "&lang=en-XA");
    expect(await page.evaluate(() => [document.documentElement.lang, document.querySelector("#best h2")!.textContent!.startsWith("[")])).toEqual(["en-XA", true]);
    await page.screenshot({ path: join(OUT, "desk-en-XA.png") });
    sameFolder(x);
  });
});
