// The single file's library and host (PLAN.md WP-7.4, WP-F.26), bundled into m3a.js: the CC0 subset m3a.js carries as
// text (each set's manifest, catalog and clip files, their lock, the license texts of its tier, the credits block)
// opened as @m3a/library/node's openLibrary opens a directory: the same Library, verified with core's portable SHA-256
// (the same content ids a recipe compiled on it records as on the packages). Its host for the tools keeps files in
// memory (`host.files`, keyed by `fileKey` however a key is set or read): what a caller puts there, and what a tool
// writes (recipe.compile's clip, a sheet's PNG, made with ./deflate.ts), read back by the calls after it, game.json's
// tiers too. `cli(argv)` runs an m3a command line on it as the bin runs one on the packages. No file system and no Node
// built-in: m3a.js runs in a browser too.
import { recipe } from "@m3a/core";
import { Library, TIERS, type LibraryLock, type LibraryOptions, type LibrarySource, type Tier } from "@m3a/library";
import { raster } from "@m3a/sensors";
import { registry, runCli, tools } from "@m3a/tools";
import { zlib } from "./deflate.ts";

/** What m3a.js carries: each set's files by name, the lock over them, the license texts by SPDX id, the credits block. */
export interface BundleData {
  sets: Record<string, Record<string, string>>;
  lock: LibraryLock;
  licenses: Record<string, string>;
  credits: string;
}

/** m3a.js's files, by path relative to the working directory it stands in for: a text or the bytes of a binary. */
export type Files = Map<string, string | Uint8Array>;

/** m3a.js's files as a Map whose set, get, has and delete name a file by `fileKey`, so "./x.json" set by a caller is the
 *  "x.json" a tool reads, and a path fileKey refuses is refused there too (E_PATH). */
class FileMap extends Map<string, string | Uint8Array> {
  override set(path: string, file: string | Uint8Array): this {
    return super.set(fileKey(path), file);
  }
  override get(path: string): string | Uint8Array | undefined {
    return super.get(fileKey(path));
  }
  override has(path: string): boolean {
    return super.has(fileKey(path));
  }
  override delete(path: string): boolean {
    return super.delete(fileKey(path));
  }
}

/** m3a.js's host: the tools' Host over the library it carries and its files in memory (`files`). */
export type MemoryHost = registry.Host & { readonly files: Files };

/** What m3a.js's `cli` resolves to: the command's exit code (0 ok, 1 findings or a failed tool, 2 a usage error) and
 *  the text the m3a bin would print. */
export interface CliResult {
  exit: number;
  text: string;
}

/** A path as m3a.js's files key it: relative, "." and empty parts dropped, ".." resolved; E_PATH (usage) for an
 *  absolute path, or one that leads out of the working directory, as the Node host refuses them, and for one that names
 *  the working directory itself (".", "a/.."), which is no file. */
export function fileKey(path: string): string {
  const out: string[] = [], refuse = (why: string) => new registry.ToolError("E_PATH", `${/^[\w./-]+$/.test(path) ? path : "the path"} ${why}; m3a.js's files are named relative to the working directory, as host.files keys them`, true);
  if (!path.trim()) throw refuse("is empty");
  if (/^([A-Za-z]:|[\\/])/.test(path)) throw refuse("is absolute");
  for (const s of path.split(/[\\/]/).filter((x) => x && x !== ".")) {
    if (s !== "..") out.push(s);
    else if (out.pop() === undefined) throw refuse("is outside the working directory");
  }
  if (!out.length) throw refuse("is the working directory itself, not a file");
  return out.join("/");
}

/** The tiers game.json in `files` opts in to, in TIERS' order; undefined without it or its "tiers". E_GAME (usage) for
 *  one that isn't a JSON object or names a tier there is not, as the Node host reads it. */
function gameTiers(files: Files): Tier[] | undefined {
  const f = files.get("game.json");
  if (f === undefined) return undefined;
  const bad = (why: string) => new registry.ToolError("E_GAME", `game.json ${why}: "tiers" lists tiers, of ${TIERS.join(", ")}, as { "tiers": ["cc0", "cc-by"] }`, true);
  let game: unknown;
  try {
    game = JSON.parse(typeof f === "string" ? f : new TextDecoder().decode(f));
  } catch {
    throw bad("is not JSON");
  }
  if (typeof game !== "object" || game === null || Array.isArray(game)) throw bad("is not a JSON object");
  const tiers = (game as { tiers?: unknown }).tiers;
  if (tiers === undefined) return undefined;
  if (!Array.isArray(tiers) || !tiers.length || tiers.some((t) => !(TIERS as readonly unknown[]).includes(t))) throw bad("names no tiers, or one there is not");
  return TIERS.filter((t) => tiers.includes(t));
}

/** The single file's library and host over `data`: `openLibrary` (CC0 alone by default, as the packages'),
 *  `licenseText`, the tools' `host` (the library at a call's tiers, else game.json's in its files, else cc0; its files
 *  in memory, which tools read, write and remove; images kept there as PNG bytes under check-output/<tool>/), `cli`
 *  over that host, and the source. */
export function bundled(data: BundleData): { openLibrary: (opts?: LibraryOptions) => Library; licenseText: (id: string) => string | null; host: MemoryHost; cli: (argv: readonly string[], opts?: { files?: Record<string, string | Uint8Array> }) => Promise<CliResult>; source: LibrarySource } {
  const source: LibrarySource = {
    sets: () => Object.keys(data.sets),
    files: (set) => Object.keys(data.sets[set] ?? {}),
    read: (set, file) => {
      const text = data.sets[set]?.[file];
      if (text === undefined) throw new Error(`m3a.js: no file ${set}/${file} in the bundle`);
      return text;
    },
  };
  const held = new Set(Object.values(data.sets).map((s) => (JSON.parse(s["_set.json"]!) as { tier: Tier }).tier));
  const licenseText = (id: string): string | null => data.licenses[id] ?? null;
  const openLibrary = (opts: LibraryOptions = {}): Library => {
    const warn = opts.warn ?? ((m: string) => console.warn(m));
    for (const t of (opts.tiers ?? []).filter((x) => !held.has(x))) warn(`m3a.js carries CC0 clips alone (tools/bundle/manifest.json), no ${t} set: ${t === "local" ? "local sets never ship (D10)" : `the packages carry them (npm install @m3a/library @m3a/library-${t}, or the m3a-library-${t} tarball npm run pack writes)`}`);
    return new Library(source, { sha256: recipe.sha256, lock: data.lock, ...opts, warn });
  };
  // one library per set of tiers, verified once; what opening it warned (a tier m3a.js doesn't carry) goes to every
  // call it serves, and a call's own warnings (a deprecated id) to that call
  const opened = new Map<string, { lib: Library; built: string[]; to: string[] }>(), files: Files = new FileMap();
  const missing = (p: string) => new registry.ToolError("E_PATH", `can't read ${fileKey(p)}: m3a.js's files hold none (it reads no disk: put the file in host.files first, or pass its text)`, true);
  const got = (p: string) => files.get(p) ?? null;
  const host: MemoryHost = {
    files,
    read: async (p) => ((f) => (f === null ? Promise.reject(missing(p)) : typeof f === "string" ? f : new TextDecoder().decode(f)))(got(p)),
    tryRead: async (p) => ((f) => (f === null ? null : typeof f === "string" ? f : new TextDecoder().decode(f)))(got(p)),
    bytes: async (p) => ((f) => (f === null ? Promise.reject(missing(p)) : typeof f === "string" ? new TextEncoder().encode(f) : f))(got(p)),
    write: (p, d) => ((k) => (files.set(k, d), k))(fileKey(p)),
    remove: (p) => void files.delete(p),
    library(tiers) {
      const want = [...(tiers ?? gameTiers(files) ?? ["cc0"])], key = want.join(",");
      let o = opened.get(key);
      if (!o) {
        const built: string[] = [], box = { lib: null as unknown as Library, built, to: built };
        box.lib = openLibrary({ tiers: want, warn: (m) => box.to.push(m) });
        opened.set(key, (o = box));
      }
      const warnings = [...o.built];
      o.to = warnings;
      return { library: o.lib, source, licenseText, tiers: want, warnings };
    },
    image(tool, name, img) {
      const png = raster.encodePng(img, zlib), path = `check-output/${tool}/${name}.png`;
      files.set(path, png);
      return { path, png };
    },
  };
  const cli = async (argv: readonly string[], opts: { files?: Record<string, string | Uint8Array> } = {}): Promise<CliResult> => {
    if (!Array.isArray(argv)) throw new TypeError(`cli takes the command's words as an array, as cli(["search", "jab"]), not ${typeof argv}`);
    for (const [p, f] of Object.entries(opts.files ?? {})) files.set(p, f);
    let text = "";
    const exit = await runCli(tools, argv, { print: (t) => void (text += t), write: (p, t) => void host.write!(p, t), host });
    return { exit, text };
  };
  return { openLibrary, licenseText, host, cli, source };
}
