// The showcase's fixed choices (WP-F.24), read by its Vite config in Node and by the page: the sets it carries whole
// (the CC0 default pack, so search covers what an agent gets by default) and those it cuts to the clips it uses, the
// test characters a visitor picks from, the demos' documents, the example searches and the links out. The clips it
// shows are game.json's (its tiers too), so license.check reads the same list in Node and on the page.

/** The sets the page carries whole: the CC0 default pack an agent's library opens by default. */
export const WHOLE_SETS: readonly string[] = ["MESH2MOTION", "QUATERNIUS_3D2DGE", "QUATERNIUS_SHARDFALL"];

/** The sets the page carries cut to the clips it uses (their manifests whole, their catalogs cut to match). */
export const CUT_SETS: readonly string[] = ["STYLE100", "STYLE100_RUN"];

/** The test characters a visitor picks from (built in code): one each of heroic, bulky, child and tall. Never the chibi
 *  seeds (0, 5, 10, 15) or those without chest bones (5, 11, 17): the demo graph fails or warns more on them. */
export const CHARACTERS: readonly { id: string; line: string }[] = [
  { id: "gen-1", line: "char.heroic" },
  { id: "gen-2", line: "char.bulky" },
  { id: "gen-18", line: "char.child" },
  { id: "gen-19", line: "char.tall" },
];

/** The character the page opens on. */
export const DEFAULT_CHARACTER = "gen-1";

/** The button-driven graph and the script graph.sim runs it through (demo/, verified at build time on gen-1). */
export const GRAPH_PATH = "demo/Showcase_Locomotion.json";
/** The 15 s script that presses the demo's buttons in turn, as graph.sim runs it. */
export const SCRIPT_PATH = "demo/Showcase_Run.json";

/** The recipe the exaggerate slider recompiles (spec/recipes/, bundled by the gallery's library module). */
export const RECIPE_PATH = "spec/recipes/Big_Walk.json";

/** Example searches, as a visitor might type them. */
export const QUERIES: readonly string[] = ["sneaking walk", "jump", "wave", "sword attack", "loop speed>1.5"];

/** The repository and the files a visitor's agent reads first. */
export const REPO = "https://github.com/michaelcrosato/my-3danimations";
/** llms.txt on GitHub's raw host: what an agent fetches to learn the package. */
export const LLMS_TXT = "https://raw.githubusercontent.com/michaelcrosato/my-3danimations/main/llms.txt";
/** Where a visitor's feedback goes: a new issue on the repository (title and body only; a labels= parameter 404s). */
export const NEW_ISSUE = `${REPO}/issues/new`;

/** The prefix of every key the page keeps in this browser's storage (52in1 shares one origin across games). */
export const STORE_PREFIX = "m3a:";
