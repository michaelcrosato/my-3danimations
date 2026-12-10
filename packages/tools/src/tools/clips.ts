// One way to name a clip for every clip tool (PLAN.md WP-7.2): a library id (SET/Name, at the game's tiers), a workshop
// copy (WORKSHOP/Name: workshop/Name.json, its origin and rest kept in its history while that history is the file's), a
// .json path, or the clip's JSON. A file or JSON clip is checked with @m3a/core's validator and takes its rest from a
// set's manifest. A refusal names the closest id, or the game.json line that opts in to a tier; an id no set has that
// names the clip recipe.compile made here, or the manual's recipe, graph or script, is said to. And a recipe resolver
// over the library and the workshop, with the bounds on a recipe (its running length, steps, samples, the samples its
// clip's keys are fitted to, and the list points its steps read at each sample) that compiling it needs.
import { format, recipe, validate, validation, type Clip, type Rest } from "@m3a/core";
import { LibraryError, packHint, tierOf, type SourceAbout, type Tier } from "@m3a/library";
import { ToolError, type LibraryAccess, type ToolContext } from "../registry/registry.ts";
import { closest, quote } from "../registry/schema.ts";
import { absolute, arg, call, count, oneLine } from "./common.ts";
import { sample, SAMPLES, scriptFor } from "./samples.ts";
import { readTarget, WORKSHOP, workshopName } from "./workshop.ts";

/** Where a clip's rest comes from: the set and key (the clip's restSrc) of a manifest's source, with that source. */
export type ClipSource = SourceAbout & { set: string; key: string };

/** A clip loaded for a tool: its id, the clip, its rest, the set its id names (WORKSHOP for a workshop copy), `home`,
 *  the set it belongs to (a workshop copy's origin's: its history's, else the set of the library clip its provenance
 *  names; a file's own set, else that one's; its tier and rest are looked up there), that set's tier (null when it is
 *  no library set), its rest's source (null when only a history kept the rest), the library clip its workshop history
 *  names (`origin`; null for any other), where it came from, its file and text (null for a library clip), and its
 *  workshop name (null unless a workshop copy). */
export interface ClipRef {
  id: string;
  clip: Clip;
  rest: Rest;
  set: string;
  home: string;
  tier: Tier | null;
  source: ClipSource | null;
  origin: string | null;
  where: "library" | "workshop" | "file" | "text";
  path: string | null;
  text: string | null;
  name: string | null;
}

/** A clip read for its own data alone (readClip): a ClipRef whose rest is null when no set has it. */
export type ClipData = Omit<ClipRef, "rest"> & { rest: Rest | null };

/** The set a clip id names: its part before the "/". */
const setOf = (id: string): string => id.split("/")[0]!;

/**
 * How replies name a loaded clip: `as`, the way a next hint gives it to be called again (its library id, WORKSHOP/<Name>
 * for a workshop copy however it was given, so its history applies, or its path as given, single-quoted where the
 * shell would split it), or `<whose JSON>` / `<whose file>` for clip JSON, an absolute path or a path with a control
 * character, which no reply echoes; and `title`, the way a verdict names it: `as`, or for those its id with "(whose
 * JSON)" or "(whose file)". `whose` tells two clips apart (diff's "a's" and "b's").
 */
export function naming(ref: Pick<ClipRef, "id" | "where" | "path" | "name">, whose = "the clip's"): { as: string; title: string } {
  if (ref.where === "library") return { as: ref.id, title: ref.id };
  if (ref.where === "workshop") return { as: `${WORKSHOP}/${ref.name}`, title: `${WORKSHOP}/${ref.name}` };
  const hidden = ref.where === "text" ? "JSON" : absolute(ref.path!) || /\p{Cc}/u.test(ref.path!) ? "file" : null;
  return hidden ? { as: `<${whose} ${hidden}>`, title: `${ref.id} (${whose} ${hidden})` } : { as: arg(ref.path!), title: arg(ref.path!) };
}

/** What a hint's flag passes for an argument replies name `as` (call quotes it): `as` where naming hid it (`<the clip's
 *  JSON>`, `<the clip's file>`), else the argument as given. */
export const given = (as: string, value: string): string => (as.startsWith("<") ? as : value);

/** How prose names what a hint names `as` (naming's `as`, characterName): the same words without the angle brackets,
 *  outside backticks (a refusal, a verdict, a line or a data field): "the clip's file", "the character's JSON", or the
 *  path as given (`arg`). A hint keeps `as` itself. */
export const prose = (as: string): string => (as.startsWith("<") && as.endsWith(">") ? as.slice(1, -1) : as);

/** How prose names a clip given as a file or JSON (null `path`): "the clip's JSON", "the clip's file" (an absolute path
 *  or one with a control character, which no reply echoes), else its path as given (`arg`). */
const saidOf = (path: string | null): string => prose(naming({ id: "", where: path === null ? "text" : "file", path, name: null }).as);

/** A license's parts: a composed clip carries each of its inputs' licenses, joined with " AND " (D10). */
export const parts = (license: string): string[] => license.split(" AND ").map((p) => p.trim());
/** Whether a game at `tiers` may use what `tier` holds: that tier is among them, or local, which holds anything. */
export const fits = (tier: Tier, tiers: readonly Tier[]): boolean => tiers.includes(tier) || tiers.includes("local");
/** What a clip's provenance names: its `orig` and its recipe's inputs. */
export const namedBy = (clip: Clip): unknown[] => [clip.provenance.orig, ...Object.keys((clip.provenance as { recipe?: { inputs?: object } }).recipe?.inputs ?? {})];
/** The library clips among `xs`, each once. */
export function libraryClips(lib: LibraryAccess, xs: readonly unknown[]): string[] {
  const is = (x: unknown): x is string => {
    const [set = "", name] = typeof x === "string" ? x.split("/") : [];
    return lib.source.sets().includes(set) && lib.source.files(set).includes(`${name}.json`);
  };
  return [...new Set(xs.filter(is))];
}

/**
 * What shipping `ref` needs that the game's tiers lack (D93: a file, JSON or workshop clip loads whatever its tier, so
 * it is flagged rather than refused; a library id is held to the tiers before it loads): the tiers of the set it
 * belongs to and of the library clips it names (its workshop origin, its provenance's orig and recipe inputs), and of
 * each part of its license, as license.check would fail it. The warning's text (naming the game.json line to add), or
 * null when the game may ship it.
 */
export function tierWarning(lib: LibraryAccess, ref: ClipData): string | null {
  if (ref.where === "library") return null;
  const license = ref.clip.provenance.license, sets = [...new Set([...(ref.tier ? [ref.home] : []), ...libraryClips(lib, [ref.origin, ...namedBy(ref.clip)]).map(setOf)])];
  const out = sets.map((s) => [s, lib.library.about(s).tier] as const).filter(([, t]) => !lib.tiers.includes(t)), title = naming(ref).title;
  const missing = [...new Set([...out.map(([, t]) => t), ...parts(license).map(tierOf).filter((t) => !fits(t, lib.tiers))])];
  if (missing.includes("local")) return `${title}: its license (${license}) fits no tier a shipped game opts in to (D10)`;
  const why = `${out.map(([s, t]) => `${s} is a ${t} set, `).join("")}its license is ${license}`;
  return missing.length ? `add ${missing.map((t) => `"${t}"`).join(" and ")} to "tiers" in game.json before shipping ${title}: ${why}` : null;
}

/** Puts tierWarning's line for `ref` among the call's warnings (once), which the registry puts first among the reply's
 *  lines. */
export function flagTier(lib: LibraryAccess, ref: ClipData): void {
  const warn = tierWarning(lib, ref);
  if (warn && !lib.warnings.includes(warn)) lib.warnings.push(warn);
}

/**
 * Loads the clip `ref` names: its JSON (starting with "{"), a .json path, WORKSHOP/<Name> (or its file's path, read as
 * that id so its history applies), or a library id at the game's tiers. Refusals: E_NO_CLIP, E_NO_SET and E_TIER
 * (usage); E_CLIP (usage for JSON given inline, an error for a file); E_REST when no set has its rest; E_TAMPERED (an
 * error). Only a library id is held to the game's tiers: a file, JSON or workshop copy is the user's and loads whatever
 * set it came from, its `tier` saying which; when the game couldn't ship it, the call's warnings say so (tierWarning),
 * which the registry puts first among the reply's lines, for every tool that loads a clip.
 */
export async function loadClip(ctx: ToolContext, ref: string): Promise<ClipRef> {
  const r = await readClip(ctx, ref);
  flagTier(ctx.library(), r);
  if (r.rest) return { ...r, rest: r.rest };
  throw new ToolError("E_REST", `${saidOf(r.path)} names rest ${quote(r.clip.restSrc)}, which no set's manifest has; make it on a library rest (each set's _set.json lists its sources)`, r.where === "text");
}

/** As loadClip, for a tool that needs only the clip's own data (license.check): a clip whose rest no set has (and no
 *  history kept) loads too, its rest null. A workshop copy's history counts only as the edit tools read it (workshop.ts
 *  readTarget): the file's own, or stepped back from a write cut short; set aside (the file changed outside m3a, or
 *  the history unreadable), the file is read as any clip file is. */
export async function readClip(ctx: ToolContext, ref: string): Promise<ClipData> {
  const lib = ctx.library(), given = ref.trim(), name = workshopName(given);
  if (name !== null) {
    const t = await readTarget(ctx, name), h = t.history;
    if (t.text === null) throw new ToolError("E_NO_CLIP", `no workshop clip ${quote(t.id)} (${t.path}); \`fix <a library clip> --save_as ${t.id}\` makes one (edit takes --save_as the same way)`, true);
    return fromText(lib, t.text, "workshop", t.path, name, h && { origin: h.from, rest: h.rest });
  }
  if (given.startsWith("{")) return fromText(lib, given, "text", null, null);
  if (/\.json$/i.test(given)) return fromText(lib, await ctx.read(given), "file", given, null);
  try {
    return fromLibrary(lib, given);
  } catch (err) {
    // an id no set has may name what the working directory or the manual holds: said, before the closest clip
    throw (err instanceof ToolError && (err.code === "E_NO_SET" || err.code === "E_NO_CLIP") && (await namedElsewhere(ctx, given))) || err;
  }
}

/** A clip from its text: parsed and checked with core's validator (read mode), its rest from its history (`kept`) or a
 *  manifest. E_CLIP when it is no clip (usage for JSON given inline). */
export function fromText(lib: LibraryAccess, text: string, where: "workshop" | "file" | "text", path: string | null, name: string | null, kept?: { origin: string; rest: Rest } | null): ClipData {
  const what = saidOf(path), inline = where === "text";
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new ToolError("E_CLIP", `${what} is not JSON: ${oneLine(err)}`, inline);
  }
  const r = validate(data, { mode: "read" });
  if (!r.ok) throw new ToolError("E_CLIP", `${what} is not a valid clip (${count(r.errors.length, "error")}): ${validation.formatIssue(r.errors[0]!).replace(/\s*\n\s*/g, "; ")}`, inline);
  const clip = data as Clip, set = setOf(clip.id), sets = lib.source.sets(), orig = clip.provenance.orig;
  const home = kept ? setOf(kept.origin) : !sets.includes(set) && typeof orig === "string" && sets.includes(setOf(orig)) ? setOf(orig) : set;
  const found = restFor(lib, clip, home), tier = sets.includes(home) ? lib.library.about(home).tier : null;
  return { id: clip.id, clip, rest: kept?.rest ?? found?.rest ?? null, set, home, tier, source: found?.source ?? null, origin: kept?.origin ?? null, where, path, text, name };
}

/** A library clip, its refusal turned into a tool's. */
function fromLibrary(lib: LibraryAccess, id: string): ClipRef {
  try {
    const got = lib.library.clip(id), key = got.clip.restSrc, src = lib.library.about(got.set).sources[key]!;
    return { id: got.clip.id, clip: got.clip, rest: got.rest, set: got.set, home: got.set, tier: got.tier, source: { ...src, set: got.set, key }, origin: null, where: "library", path: null, text: null, name: null };
  } catch (err) {
    throw err instanceof LibraryError ? refusal(err, id, lib) : err;
  }
}

/**
 * The rest `clip` was made on and its source: in the manifest of `set` (the one its id names by default), else of the
 * first set by name with its restSrc (rest names repeat across sets: UAL1 is in both QUATERNIUS sets). Every tier is
 * read, since a rest is no clip. Null when no set has it.
 */
export function restFor(lib: LibraryAccess, clip: Clip, set = setOf(clip.id)): { rest: Rest; source: ClipSource } | null {
  const sets = lib.source.sets().sort();
  for (const s of [set, ...sets].filter((x) => sets.includes(x))) {
    const src = lib.library.about(s).sources[clip.restSrc];
    if (src) return { rest: src.rest, source: { ...src, set: s, key: clip.restSrc } };
  }
  return null;
}

/** The visible clip id closest to `id`: in its set (or the nearest set's name), the shortest name beginning with the
 *  asked one, else the nearest name by edit distance; undefined when the game sees no clip. */
export function suggestId(lib: LibraryAccess, id: string): string | undefined {
  const setOf = (x: string) => x.slice(0, Math.max(0, x.indexOf("/"))), nameOf = (x: string) => x.slice(x.indexOf("/") + 1);
  const ids = lib.library.catalog().map((r) => r.id), set = id.includes("/") ? closest(setOf(id), [...new Set(ids.map(setOf))]) : undefined;
  const pool = set === undefined ? ids : ids.filter((x) => setOf(x) === set), name = nameOf(id).toLowerCase();
  const begins = pool.filter((x) => nameOf(x).toLowerCase().startsWith(name)).sort((a, b) => a.length - b.length)[0];
  const near = closest(name, pool.map(nameOf));
  return begins ?? pool.find((x) => nameOf(x) === near);
}

/** A set an opt-in pack holds that this install lacks (`Library#missingPack`), said alike by every tool: that pack named,
 *  as `packHint` adds it, and the opt-in too when the game's `tiers` leave the set's tier out (`instead`: what else the
 *  caller may do then). */
export const lacked = (set: string, tier: Tier, tiers: readonly Tier[], instead: string): string =>
  `${set} is a ${tier} set this install lacks${tiers.includes(tier) ? "" : `, and this game opts into ${tiers.join(", ")}: opt in and add its pack, or ${instead}`}; ${packHint(tier)}`;

/** A library refusal as a tool's: an unknown clip or set (usage, naming the closest visible id, or the pack that holds a
 *  set this install lacks: lacked), a tier the game hasn't opted in to (usage, naming the line to add to game.json), or
 *  a tampered file (an error). */
export function refusal(err: LibraryError, id: string, lib?: LibraryAccess): ToolError {
  const set = id.split("/")[0]!, apart = lib && id.includes("/") && (err.code === "E_NO_SET" || err.code === "E_NO_CLIP") ? lib.library.missingPack(set) : null;
  if (apart) return new ToolError("E_NO_SET", lacked(set, apart, lib!.tiers, "use a clip from those tiers"), true);
  const said = err.message.replace(/^library: /, ""), near = lib && err.code !== "E_TIER" && err.code !== "E_TAMPERED" ? suggestId(lib, id) : undefined;
  const hint = near ? `; did you mean ${quote(near)}?` : "";
  if (err.code === "E_TAMPERED") return new ToolError(err.code, said);
  if (err.code === "E_TIER") {
    const tier = /(?:,| is) a (\S+) set/.exec(said)?.[1]; // a clip's ("X" is in SET, a cmu set) or a set's (SET is a cmu set)
    return new ToolError(err.code, tier ? said.replace(/opt in with \{ tiers: \[[^\]]*\] \}/, `add "${tier}" to "tiers" in game.json`) : said, true);
  }
  if (!id.includes("/")) return new ToolError("E_NO_CLIP", `${quote(id)} is no clip id: give SET/Name (search finds them), a .json path or the clip's JSON${hint}`, true);
  if (/names rest/.test(said)) return new ToolError("E_REST", said);
  return new ToolError(err.code, `no ${err.code === "E_NO_SET" ? `set ${quote(id.split("/")[0])}` : `clip ${quote(id)}`}${hint}`, true);
}

/** The file recipe.compile writes a recipe's clip of id `id` to: check-output/recipe.compile/<Name>.clip.json. */
export const compiledPath = (id: string): string => `check-output/recipe.compile/${id.split("/")[1]}.clip.json`;

/** The file recipe.compile wrote for clip id `id` (compiledPath), when the working directory holds it with that id: a
 *  recipe of that id compiled here. Null otherwise, and on a surface that reads no files. */
export async function compiledClip(ctx: ToolContext, id: string): Promise<string | null> {
  if (!id.split("/")[1]) return null;
  const path = compiledPath(id), text = await ctx.tryRead(path).catch(() => null);
  try {
    return text !== null && (JSON.parse(text) as { id?: unknown }).id === id ? path : null;
  } catch {
    return null;
  }
}

/** The manual's script of `id` or the one that runs its graph `id` (samples.ts), and that graph: [graph, script]. */
function manualRun(id: string): [string, string | undefined] | undefined {
  const script = sample("script", id), graph = script !== undefined ? (JSON.parse(script) as { graph: string }).graph : sample("graph", id) !== undefined ? id : undefined;
  return graph === undefined ? undefined : [graph, script !== undefined ? id : scriptFor(graph)];
}

/**
 * What a library id no set has names, when the working directory or the manual says (the tester's `describe
 * KNIGHT/Slash_Hit`, answered with an unrelated clip): the clip recipe.compile made of that id here (compiledClip: the
 * file to give in its place); or the manual's recipe, graph or script of that id (samples.ts), no clip, with the call
 * that compiles the recipe, or the one that runs the graph on its script, the recipes it plays compiled first (each
 * as the manual's complete example does). Undefined when neither does.
 */
async function namedElsewhere(ctx: ToolContext, id: string): Promise<ToolError | undefined> {
  const compiled = await compiledClip(ctx, id), not = (what: string, next: string) => new ToolError("E_NO_CLIP", `${quote(id)} is the manual's ${what}, not a clip`, true, { next });
  if (compiled !== null) return new ToolError("E_NO_CLIP", `no library clip ${quote(id)}: ${compiled} is the clip recipe.compile made of that id here`, true, { next: `give ${compiled} in its place` });
  if (sample("recipe", id) !== undefined) return not("recipe", `${call("recipe.compile", [id])} compiles it into ${compiledPath(id)}, the clip file to give in its place`);
  const run = manualRun(id);
  if (!run) return undefined;
  const [graph, script] = run, plays = Object.keys(SAMPLES.recipe).filter((r) => SAMPLES.graph[graph]!.includes(JSON.stringify(r)));
  const made = await Promise.all(plays.map(async (r) => ({ r, file: await compiledClip(ctx, r) }))), first = made.filter((m) => m.file === null).map((m) => call("recipe.compile", [m.r]));
  const sim = call("graph.sim", [graph], { script, clips: made.length ? made.map((m) => m.file ?? compiledPath(m.r)) : undefined });
  return not(graph === id ? "graph" : "script, game input over time", `${first.length ? `${first.join(", ")} compiles the clip it plays; then ` : ""}${sim} runs it`);
}

/** The most steps a recipe (or an edit's chain) compiles in one call. */
export const MAX_RECIPE_STEPS = 64;
/**
 * The most samples a recipe's steps build in one call: the sum over its steps of each one's running length times the
 * recipe's fps (30 by default). Compile builds every step's track in full, and its heaviest operation, smooth over its
 * widest window (5 s), costs about 0.57 ms a sample at 120 fps here (on a 60 s track at 120 fps: 4.1 s a step; look
 * 0.05 ms a sample, stiffen 0.04, the others under 0.004); the verifier's 600 s track at 120 fps took about 37 s a
 * smooth step, ten of them 371 s. At this limit the heaviest recipe (64 steps, nearly all smooths over 5 s at 120 fps,
 * on a 13 s track) takes about 60 s here to build its steps, its key fit apart (MAX_FIT_SAMPLES); spec/recipes/* and
 * the bench starters' recipes build a few thousand.
 */
export const MAX_STEP_SAMPLES = 100_000;
/**
 * The most list points a recipe's steps read in one call: each list core reads through again at every sample of its
 * step (a pin's path and a blend's weight curve, point by point to the sample's time; a sequence's items, to the one
 * playing), its length times the step's samples (its length times the recipe's fps), summed over the steps. Nothing
 * else bounds those lists but io's 64 MB text: the verifier's pin of 600,000 points on 400 s at 120 fps took 128 s, and
 * near that limit one would take 10 to 15 minutes. A read costs about 4 to 6 ns here (a pin of 100,000 points packed
 * at its start, every sample reading them all, on 3,000 samples: 1.6 s more than one of 2), so this limit adds at most
 * about 0.6 s; spec/recipes/* and the bench starters' recipes read a few thousand.
 */
export const MAX_LIST_READS = 100_000_000;
/**
 * The most samples one call fits a clip's keys to: the recipe's last step's length times its fps. Core's key fit
 * (compile.ts keysOf) measures every frame again each time it adds a key, so its cost grows with the samples times the
 * keys it adds, about with the square of the samples where a motion's keys can't meet the 30 mm budget. Measured here
 * through core's compile, sequences of one clip's copies, fade 0: QUATERNIUS_3D2DGE/Walk_Loop 30, 60, 90 and 120 s at
 * 30 fps took 1.1, 5.5, 14.0 and 22.8 s; QUATERNIUS_3D2DGE/Jog_Fwd_Loop 120 s at 30 fps 31.6 s, and 30 s at 120 fps
 * (3,583 samples) 52.9 s. Every library clip so sequenced to about 30 s at 30 fps (1,389 clips, about 900 samples) took
 * 6.8 s at most (QUATERNIUS_SHARDFALL/NinjaJump_Start, 712 keys of 899 samples), and to about 5 s at 120 fps (1,253;
 * those whose turns pass the format's yaw left out) 0.24 s. That densest one at this limit, 120 s at 30 fps (3,410 keys
 * of 3,597 samples), took 111.9 s (60 s: 21.4 s): keys can't outnumber samples, so about 2 minutes is the most one call
 * fits here (a fit linear in its keys is core's to make). At this limit a recipe at 30 fps makes a clip of at most 2
 * minutes, as long as the longest take one import fits (exchange.ts MAX_TAKE), and one at 120 fps half a minute;
 * spec/recipes/* and the bench starters' recipes make a few seconds.
 */
export const MAX_FIT_SAMPLES = 3_600;
/** How bounded's refusals name what the call asked for, and what its caller can change: a recipe's steps and fps
 *  (recipe.compile), or an edit's ops on its clip (change.ts). */
export interface Asked {
  /** What built the samples, given the recipe's steps ("the recipe's 12 steps"), or not ("the recipe's steps"). */
  all(steps?: number): string;
  /** How to build fewer samples in all. */
  fewer: string;
  /** What else reads fewer list points (", or a lower fps"), or "". */
  lower: string;
  /** How to make a clip short enough for its keys to be fitted in one call. */
  shorter: string;
}
/** A recipe's words (recipe.compile): its steps and its fps. */
export const RECIPE_ASKED: Asked = {
  all: (steps) => `the recipe's ${steps === undefined ? "steps" : count(steps, "step")}`,
  fewer: "use fewer steps, or a lower fps",
  lower: ", or a lower fps",
  shorter: "make it shorter (a graph plays parts in turn), or at a lower fps",
};
/** The list a recipe step reads through at each of its samples (MAX_LIST_READS), as the reply names it, or none. */
function listOf(s: recipe.Step): { points: number; what: string; fix: string } | undefined {
  const of = (v: unknown, what: string, fix: string) => (Array.isArray(v) ? { points: v.length, what, fix } : undefined);
  return s.op === "pin" ? of(s.path, "its N-point path", "fewer path points") : s.op === "blend" ? of(s.w, "its N-point weight curve", "fewer curve points") : s.op === "sequence" ? of(s.items, "its N items", "fewer, longer items") : undefined;
}

/**
 * Refuses (usage E_ARGS) a recipe one of whose steps runs past the most a clip may last (format.LIMITS.dur, M2-E010),
 * naming the step (`where`): compile builds each step's track in full, so slow retimes or a long sequence would run out
 * of memory long before the result's own check. And one of more than MAX_RECIPE_STEPS steps; or whose steps build more
 * than MAX_STEP_SAMPLES samples in all (each step's length times the recipe's fps), naming the total; or read more than
 * MAX_LIST_READS list points (a pin's path, a blend's weight curve, a sequence's items, each at every sample of its
 * step), naming the step that reads most; or whose clip, its last step, is longer than MAX_FIT_SAMPLES samples (its
 * length times the fps): its key fit's cost, naming the step that last changed its length (a sequence, a retime), or
 * "the clip" when a clip step's own span is the cause (an edit's file, a slice of it), not a later step that keeps it.
 * Each names what the call can change as `asked` words it (a recipe's steps and fps by default). A step's length: a
 * clip's span of the clip `clipOf` gives (none: 0, for compile to name), a sequence its items' sum, a blend its longer
 * input, a layer its base, a retime its input over its speed (or its dur), any other step its input's.
 */
export function bounded(r: recipe.Recipe, clipOf: (id: string) => Clip | undefined, where = (step: number) => `step ${step}`, asked: Asked = RECIPE_ASKED): void {
  const most = format.LIMITS.dur, named = new Map<string, number>(), len = (n: unknown) => named.get(n as string) ?? 0;
  // the step whose op set each step's length (1-based): a clip, sequence or retime its own; any other its input's (a
  // blend its longer one's, a layer its base's), as the length is
  const maker = new Map<string, number>(), madeBy = (n: unknown, or: number) => maker.get(n as string) ?? or;
  if (r.steps.length > MAX_RECIPE_STEPS) throw new ToolError("E_ARGS", `the recipe has ${r.steps.length} steps, past the ${MAX_RECIPE_STEPS} one call compiles; use fewer steps`, true);
  const fps = typeof r.fps === "number" ? r.fps : 30;
  let samples = 0, reads = 0, last = 0, worst: { step: number; op: string; reads: number; samples: number; list: NonNullable<ReturnType<typeof listOf>> } | null = null;
  for (const [k, s] of r.steps.entries()) {
    const c = s.op === "clip" ? clipOf(String(s.id)) : undefined, num = (v: unknown, or: number) => (typeof v === "number" ? v : or);
    const dur = s.op === "clip" ? (c ? num(s.to, c.dur) - num(s.from, 0) : 0)
      : s.op === "sequence" ? (Array.isArray(s.items) ? s.items : []).reduce((t: number, n) => t + len(n), 0)
      : s.op === "blend" ? Math.max(len(s.a), len(s.b))
      : s.op === "layer" ? len(s.base)
      : s.op === "retime" ? (typeof s.speed === "number" ? len(s.in) / s.speed : num(s.dur, len(s.in)))
      : len(s.in);
    const by = s.op === "clip" || s.op === "sequence" || s.op === "retime" ? k + 1 : s.op === "blend" ? madeBy(len(s.a) >= len(s.b) ? s.a : s.b, k + 1) : madeBy(s.op === "layer" ? s.base : s.in, k + 1);
    named.set(`s${k + 1}`, dur);
    maker.set(`s${k + 1}`, by);
    if (typeof s.as === "string") {
      named.set(s.as, dur);
      maker.set(s.as, by);
    }
    const why = s.op === "retime" ? "retime it less slowly, or slice it first" : "use fewer or shorter clips";
    if (dur > most) throw new ToolError("E_ARGS", `${where(k + 1)}: ${s.op} makes the clip ${Math.round(dur)} s long, past the ${most} s a clip may last (M2-E010); ${why}`, true);
    samples += Math.max(0, dur) * fps;
    last = dur;
    const list = listOf(s), at = Math.ceil(Math.max(0, dur) * fps), read = (list?.points ?? 0) * at;
    reads += read;
    if (list && (!worst || read > worst.reads)) worst = { step: k + 1, op: String(s.op), reads: read, samples: at, list };
  }
  const n = r.steps.length;
  if (samples > MAX_STEP_SAMPLES) throw new ToolError("E_ARGS", `${asked.all(n)} build ${Math.ceil(samples)} samples in all (each step's length times ${fps} fps), past the ${MAX_STEP_SAMPLES} one call compiles; ${asked.fewer}`, true);
  if (worst && reads > MAX_LIST_READS) {
    const w = worst, all = reads > w.reads ? `; ${asked.all()} read ${reads} in all` : "";
    throw new ToolError("E_ARGS", `${where(w.step)}: ${w.op} reads ${w.list.what.replace("N", String(w.list.points))} at each of its ${w.samples} samples, ${w.reads} list points${all}, past the ${MAX_LIST_READS} one call compiles; use ${w.list.fix}${asked.lower}`, true);
  }
  // the clip compile writes is its last step's track, its keys fitted to each of its samples (a float's error aside: a
  // span from 0.3 to 120.3 s at 30 fps is 3,600)
  const fitted = Math.ceil(Math.max(0, last) * fps - 1e-6);
  if (fitted > MAX_FIT_SAMPLES) {
    const by = madeBy(`s${n}`, n), op = r.steps[by - 1]!.op, size = `${Math.round(last * 10) / 10} s long, ${fitted} samples at ${fps} fps`;
    throw new ToolError("E_ARGS", `${op === "clip" ? `the clip is ${size}` : `${where(by)}: ${op} makes the clip ${size}`}, past the ${MAX_FIT_SAMPLES} one call fits keys to (${Math.round((MAX_FIT_SAMPLES / fps) * 10) / 10} s at ${fps} fps); ${asked.shorter}`, true);
  }
}

/** A recipe resolver over the library (at the game's tiers) and the workshop. A resolver answers at once, so the
 *  WORKSHOP ids among `ids` (a recipe's clips) are read first; library ids go through the library's own resolver. */
export async function clipResolver(ctx: ToolContext, ids: readonly string[] = []): Promise<recipe.Resolver> {
  const base = ctx.library().library.resolver(), own = new Map<string, recipe.Resolved>();
  for (const id of new Set(ids.filter((x) => x.startsWith(`${WORKSHOP}/`)))) {
    const r = await loadClip(ctx, id);
    own.set(id, { clip: r.clip, rest: r.rest, contentId: recipe.sha256(r.text!) });
  }
  return Object.assign((id: string) => own.get(id) ?? base(id), { ids: () => [...(base.ids?.() ?? []), ...own.keys()] });
}
