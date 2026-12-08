// `npm run showcase [-- build | preview | package [--out <dir>] [--checker <path>]]` (WP-F.24): the showcase
// (apps/showcase) served by Vite with live reload, built into apps/showcase/dist, or that build served; or packaged for
// 52in1's catalogue: the page built into <out>/games/m3a-v<version>/ (the version package.json holds when it runs) and
// three covers taken of it in Chromium (CHROMIUM_PATH, SwiftShader, ?renderer=webgl2) at 960x720 and twice the pixels,
// JPEG quality 90, 1920x1440 as the catalogue asks, into <out>/covers/m3a/: the stage playing (0.jpg), the graph
// driven (1.jpg) and a search with its rows measured (2.jpg). The folder is held to the catalogue's limits (at most
// 100 files, none over 25 MiB, 95 MiB in all, no .glb); with --checker it runs 52in1's checker on <out> offline
// (`node <checker> <out> --offline`) and fails on any line it marks ✗. The default out is dist/showcase-package/.
// <out> may hold other games: the step builds into a scratch folder first, and only once that build has succeeded
// removes what an earlier package wrote (games/m3a-v<any version>/ and covers/m3a/), never anything else.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, relative, resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { finish, fmtMs, parseArgs, ROOT, usage, type Step } from "./cli.ts";

const CONFIG = join(ROOT, "apps/showcase/vite.config.ts"), VITE = join(ROOT, "node_modules/.bin/vite"), SLUG = "m3a";
/** The catalogue's limits on a game's folder. */
export const LIMITS = { files: 100, fileBytes: 25 * 1024 * 1024, totalBytes: 95 * 1024 * 1024 };
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };

/** Every file under `dir`, with its size. */
export function filesUnder(dir: string): { path: string; bytes: number }[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => {
    const path = join(e.parentPath, e.name);
    return { path: relative(dir, path), bytes: statSync(path).size };
  });
}

/** What breaks the catalogue's limits in a folder's files, or nothing. */
export function overLimits(files: readonly { path: string; bytes: number }[]): string[] {
  const total = files.reduce((n, f) => n + f.bytes, 0);
  return [
    ...(files.length > LIMITS.files ? [`${files.length} files, more than ${LIMITS.files}`] : []),
    ...files.filter((f) => f.bytes > LIMITS.fileBytes).map((f) => `${f.path} is ${f.bytes} bytes, over 25 MiB`),
    ...(total > LIMITS.totalBytes ? [`${total} bytes in all, over 95 MiB`] : []),
    ...files.filter((f) => f.path.endsWith(".glb")).map((f) => `${f.path} is a model file: the page builds its characters in code`),
  ];
}

/** Whether a folder in <out>/games/ is a build this step writes: `m3a-v` and a version (any version, so an older build
 *  is replaced), never another game's folder, whatever its name starts with. */
export const ownBuild = (name: string): boolean => new RegExp(`^${SLUG}-v\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.-]+)?$`).test(name);

/** Removes from `out` what a package step wrote there (games/m3a-v<any version>/ and covers/m3a/) and nothing else;
 *  the paths removed, from `out`. */
export function clearOwn(out: string): string[] {
  const games = join(out, "games"), gone = [
    ...(existsSync(games) ? readdirSync(games).filter(ownBuild).sort().map((d) => join("games", d)) : []),
    ...(existsSync(join(out, "covers", SLUG)) ? [join("covers", SLUG)] : []),
  ];
  for (const p of gone) rmSync(join(out, p), { recursive: true, force: true });
  return gone;
}

/** Opens the page in `dir` as the catalogue serves it (under /games/<folder>/) on WebGL 2, ready. */
async function open(page: Page, dir: string, folder: string): Promise<void> {
  const prefix = `/games/${folder}/`;
  await page.route("http://localhost:4178/**", async (route) => {
    const path = new URL(route.request().url()).pathname, file = normalize(join(dir, path.slice(prefix.length) || "index.html"));
    if (!path.startsWith(prefix) || !file.startsWith(dir) || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({ contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
  await page.goto(`http://localhost:4178${prefix}?renderer=webgl2&lang=en`);
  await page.waitForFunction(() => (window as unknown as { __m3a?: { ready?: boolean } }).__m3a?.ready !== undefined, undefined, { timeout: 60_000 });
  const error = await page.evaluate(() => (window as unknown as { __m3a: { error?: string } }).__m3a.error);
  if (error) throw new Error(`the page stopped: ${error}`);
  await page.waitForFunction(() => document.querySelector("#credits li") && !document.querySelector("#cards [data-verdict='']"), undefined, { timeout: 120_000 });
}

/** The three covers of the page in `dir`, written into `covers` (0.jpg, 1.jpg, 2.jpg). */
async function takeCovers(dir: string, folder: string, covers: string): Promise<void> {
  const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 2 });
    await open(page, dir, folder);
    // the page's handle, in the page's own JavaScript
    const m3a = "window.__m3a";
    const shot = (n: number) => page.screenshot({ path: join(covers, `${n}.jpg`), type: "jpeg", quality: 90 });
    await page.waitForTimeout(800);
    await shot(0);
    // the graph: running, a jab over the run, the list of what happened beside it
    await page.locator("#drive").scrollIntoViewIfNeeded();
    await page.evaluate(`${m3a}.drive("speed", 1.9)`);
    await page.waitForFunction(`${m3a}.state().drive?.playing?.[0]?.clip === "STYLE100_RUN/Neutral_Run"`, undefined, { timeout: 20_000 });
    await page.evaluate(`${m3a}.trigger("punch")`);
    await page.waitForTimeout(450);
    await page.evaluate(() => document.querySelector("#d-buttons")!.scrollIntoView({ block: "start" }));
    await shot(1);
    // a search, its rows measured, one of them playing
    await page.evaluate(`${m3a}.search("sneaking walk")`);
    await page.waitForFunction(() => document.querySelectorAll("#s-reply [data-verdict^='metrics']").length >= 6, undefined, { timeout: 60_000 });
    await page.click("#s-reply tr[data-clip] >> nth=2");
    await page.evaluate(() => document.querySelector("#search")!.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(900);
    await shot(2);
  } finally {
    await browser.close();
  }
}

/** The package: the page built into <out>/games/m3a-v<version>/, its covers, its limits held, 52in1's checker run. The
 *  build goes to a scratch folder first: a failed one leaves <out> as it was. `vite` is the Vite to build with. */
export async function pack(out: string, checker: string | null, vite = VITE): Promise<{ steps: Step[]; lines: string[] }> {
  const steps: Step[] = [], lines: string[] = [], version = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
  const folder = `${SLUG}-v${version}`, game = join(out, "games", folder), covers = join(out, "covers", SLUG);
  let t0 = performance.now();
  const scratch = mkdtempSync(join(tmpdir(), "m3a-showcase-"));
  try {
    const built = spawnSync(vite, ["build", "--config", CONFIG, "--outDir", scratch, "--emptyOutDir"], { cwd: ROOT, encoding: "utf8" });
    if (built.status !== 0) return { steps: [{ name: "build", ok: false, ms: performance.now() - t0, summary: "vite build failed", detail: `${built.error?.message ?? ""}${built.stdout ?? ""}${built.stderr ?? ""}`.trim().split("\n").slice(-12) }], lines };
    // the build is in hand: what an earlier package wrote goes (an older version's folder too), and nothing else
    clearOwn(out);
    mkdirSync(dirname(game), { recursive: true });
    cpSync(scratch, game, { recursive: true });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  mkdirSync(covers, { recursive: true });
  const files = filesUnder(game), bytes = files.reduce((n, f) => n + f.bytes, 0), over = overLimits(files);
  steps.push({ name: "build", ok: over.length === 0, ms: performance.now() - t0, summary: `${relative(ROOT, game) || game}: ${files.length} files, ${bytes} bytes (largest ${Math.max(...files.map((f) => f.bytes))})${over.length ? `; ${over.join("; ")}` : ""}` });
  t0 = performance.now();
  try {
    await takeCovers(game, folder, covers);
    const sizes = [0, 1, 2].map((n) => statSync(join(covers, `${n}.jpg`)).size);
    steps.push({ name: "covers", ok: true, ms: performance.now() - t0, summary: `covers/${SLUG}/0.jpg, 1.jpg, 2.jpg at 1920x1440: ${sizes.join(", ")} bytes` });
  } catch (err) {
    steps.push({ name: "covers", ok: false, ms: performance.now() - t0, summary: (err as Error).message.split("\n")[0]!.slice(0, 200) });
  }
  if (checker) {
    t0 = performance.now();
    const r = spawnSync(process.execPath, [resolve(checker), out, "--offline"], { encoding: "utf8" }), said = `${r.stdout}${r.stderr}`.trim();
    // its whole reply kept beside the e2e's screenshots (a file in <out> would be one the package doesn't hold)
    mkdirSync(join(ROOT, "check-output/showcase"), { recursive: true });
    writeFileSync(join(ROOT, "check-output/showcase/checker.txt"), `${said}\n`);
    const crosses = said.split("\n").filter((l) => l.includes("✗"));
    lines.push(said);
    steps.push({ name: "checker", ok: r.status === 0 && crosses.length === 0, ms: performance.now() - t0, summary: `${crosses.length} ✗ (exit ${r.status}): ${said.split("\n").filter(Boolean).at(-1)?.slice(0, 160) ?? ""}` });
  }
  return { steps, lines };
}

if (import.meta.main) {
  const specs = [
    { name: "out", takesValue: true, help: "package: the folder to write games/ and covers/ into (dist/showcase-package/)" },
    { name: "checker", takesValue: true, help: "package: 52in1's catalogue checker (lib/hub/catalogue-check.mjs), run on the package offline" },
  ];
  const modes = ["dev", "build", "preview", "package"];
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2), specs);
    const m = parsed.positionals[0] ?? "dev";
    if (!modes.includes(m)) throw new Error(`"${m}" isn't a mode: ${modes.join(", ")}`);
    if (m !== "package" && (parsed.flags.out !== undefined || parsed.flags.checker !== undefined)) throw new Error("--out and --checker are package's");
  } catch (err) {
    usage("showcase", err, specs);
  }
  const mode = parsed.positionals[0] ?? "dev";
  if (mode !== "package") process.exit(spawnSync(VITE, mode === "dev" ? ["--config", CONFIG] : [mode, "--config", CONFIG], { stdio: "inherit", cwd: ROOT }).status ?? 1);
  const t0 = performance.now(), out = resolve(typeof parsed.flags.out === "string" ? parsed.flags.out : join(ROOT, "dist/showcase-package"));
  const r = await pack(out, typeof parsed.flags.checker === "string" ? parsed.flags.checker : null), ok = r.steps.every((s) => s.ok), ms = performance.now() - t0;
  if (r.lines.length) process.stdout.write(`${r.lines.join("\n")}\n`);
  finish({ tool: "showcase", ok, verdict: `showcase package: ${ok ? "PASS" : "FAIL"} in ${fmtMs(ms)} (${r.steps.filter((s) => s.ok).length}/${r.steps.length}): ${out}`, steps: r.steps, warnings: [], ms, next: ok ? `52in1 plans it with: (cd <52in1> && pnpm ingest ${out} --dry-run)` : "fix what the failed step names and package again" }, parsed);
}
