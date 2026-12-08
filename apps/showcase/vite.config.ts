// Vite config for the showcase (WP-F.24): `npm run showcase` serves it, `npm run showcase -- build` writes
// apps/showcase/dist, `-- package` makes 52in1's package of it (tools/run/showcase.ts). Its plugin gives the page the
// gallery's library module (`virtual:m3a-library`, the same ids the gallery's library.ts and host.ts import), cut: the
// CC0 default pack whole (config.ts WHOLE_SETS), the cc-by sets cut to the clips the page uses (CUT_SETS: game.json's
// clips, the demo graph's and the recipe's), never CMU's, no rigs (the test characters are built in code). Before it
// builds, it checks in Node what the page will show: the whole library against its lock (openLibrary, verify), each of
// game.json's clips PASS or WARN by the metrics tool, the demo graph PASS by graph.validate and not FAIL by graph.sim
// on gen-1; any other answer fails the build. It gives the page each shown clip's motion hash (`virtual:m3a-showcase`,
// as `m3a review export` refs a clip) and the build stamp's commit. The minified page keeps its libraries' license
// comments (three.js's MIT notice).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { TIERS } from "@m3a/library";
import { openLibrary } from "@m3a/library/node";
import { intake, tools } from "@m3a/tools";
import { nodeHost } from "@m3a/tools/node";
import { buildCommit } from "../../tools/run/stamp.ts";
import { CUT_SETS, GRAPH_PATH, RECIPE_PATH, SCRIPT_PATH, WHOLE_SETS } from "./src/config.ts";
import { carried, clipsIn, type CarriedSet } from "./src/cut.ts";

const HERE = import.meta.dirname, ROOT = join(HERE, "../.."), SETS = join(ROOT, "library/sets");
const LIBRARY = "virtual:m3a-library", SET = "virtual:m3a-set/", SHOWCASE = "virtual:m3a-showcase";

/** What the build checked and carries. */
interface Built {
  sets: Record<string, CarriedSet>;
  clips: Record<string, Record<string, string>>;
  shown: { id: string; hash: string }[];
}

/** Checks in Node what the page shows, then cuts the library to what it carries; throws, naming it, on anything the
 *  page must not show. */
async function prepare(): Promise<Built> {
  const game = JSON.parse(readFileSync(join(HERE, "game.json"), "utf8")) as { tiers: string[]; clips: string[] };
  const lib = openLibrary({ tiers: TIERS, warn: () => {} });
  lib.verify();
  const read = (path: string) => JSON.parse(readFileSync(join(path.startsWith("spec/") ? ROOT : HERE, path), "utf8")) as unknown;
  const used = new Set([...game.clips, ...clipsIn(read(GRAPH_PATH)), ...clipsIn(read(RECIPE_PATH))]);
  for (const id of used) {
    const set = id.split("/")[0]!;
    if (!WHOLE_SETS.includes(set) && !CUT_SETS.includes(set)) throw new Error(`showcase: ${id} is from ${set}, a set the page doesn't carry (config.ts WHOLE_SETS, CUT_SETS)`);
    lib.clip(id);
  }
  // the tools' replies in Node, at game.json's tiers, writing nothing
  const host = { ...nodeHost(HERE), write: (p: string) => p, image: () => ({ path: null, png: null }) };
  const call = async (name: string, args: object) => tools.call(name, args, { host });
  for (const id of game.clips) {
    const r = await call("metrics", { clip: id });
    if (!new RegExp(`^metrics ${id}: (PASS|WARN)`).test(r.verdict)) throw new Error(`showcase: game.json's ${id} must measure PASS or WARN: ${r.verdict}`);
  }
  const v = await call("graph.validate", { graph: GRAPH_PATH });
  if (!/: PASS/.test(v.verdict)) throw new Error(`showcase: the demo graph must check: ${v.verdict}`);
  const s = await call("graph.sim", { graph: GRAPH_PATH, script: SCRIPT_PATH, character: "gen-1" }), sensors = (s.data as { sensors?: { verdict: string } } | null)?.sensors;
  if (!sensors || sensors.verdict === "fail") throw new Error(`showcase: the demo graph's script must not fail the sensors on gen-1: ${s.verdict}`);
  // the sets as the page carries them
  const sets: Built["sets"] = {}, clips: Built["clips"] = {};
  for (const set of [...WHOLE_SETS, ...CUT_SETS]) {
    const got = carried(set, readdirSync(join(SETS, set)), (f) => readFileSync(join(SETS, set, f), "utf8"), CUT_SETS.includes(set) ? used : null);
    [sets[set], clips[set]] = [got.set, got.clips];
  }
  return { sets, clips, shown: game.clips.map((id) => ({ id, hash: intake.motionHash(lib.clip(id).clip) })) };
}

/** The showcase's modules: the library cut as the page carries it, each set's clip files, the shown clips' hashes. */
function showcase(): Plugin {
  let built: Promise<Built> | null = null;
  const get = () => (built ??= prepare());
  return {
    name: "m3a-showcase",
    async buildStart() {
      await get();
    },
    resolveId: (id) => (id === LIBRARY || id === SHOWCASE || id.startsWith(SET) ? `\0${id}` : undefined),
    async load(id) {
      if (id === `\0${LIBRARY}`) {
        const b = await get(), loaders = Object.keys(b.sets).map((s) => `${JSON.stringify(s)}: () => import(${JSON.stringify(SET + s)}).then((m) => m.default)`);
        return [
          `export const SETS = ${JSON.stringify(b.sets)};`,
          // the lock isn't read here: the page's library checks nothing (the build checked the whole library)
          `export const LOCK = ${JSON.stringify(JSON.stringify({ sets: {}, aliases: {} }))};`,
          `export const LOADERS = {${loaders.join(",")}};`,
          "export const RIGS = {};",
        ].join("\n");
      }
      if (id.startsWith(`\0${SET}`)) return `export default ${JSON.stringify((await get()).clips[id.slice(SET.length + 1)] ?? {})};`;
      if (id === `\0${SHOWCASE}`) {
        const b = await get(), docs = Object.fromEntries([GRAPH_PATH, SCRIPT_PATH, "game.json"].map((p) => [p, readFileSync(join(HERE, p), "utf8")]));
        return [`export const SHOWN = ${JSON.stringify(b.shown)};`, `export const DOCS = ${JSON.stringify(docs)};`].join("\n");
      }
      return undefined;
    },
  };
}

export default defineConfig({
  root: HERE,
  base: "./",
  define: { __COMMIT__: JSON.stringify(buildCommit(ROOT)) },
  plugins: [showcase()],
  build: { outDir: "dist", emptyOutDir: true, target: "es2023", chunkSizeWarningLimit: 8192, reportCompressedSize: false },
  // the minifier (esbuild in this Vite) keeps each bundled library's legal comments, gathered at the end of each chunk:
  // three.js's MIT notice ships with its code
  esbuild: { legalComments: "eof" },
  logLevel: "warn",
});
