// The showcase's library cut (WP-F.24), pure so its unit test runs it: a set's catalog cut to the clips the page
// carries (the rows kept in their order, so search reads them as the library writes them), and a clip file's text with
// the whitespace between its tokens taken out (every token, a number's digits included, kept as written, so the page
// parses the same values the library holds: a smaller build, the same poses bit for bit).

/** The rows of catalog `tsv` (one clip per line, its id first) whose id is in `ids`, each line kept whole. */
export function cutCatalog(tsv: string, ids: ReadonlySet<string>): string {
  const rows = tsv.split("\n").filter((line) => line && ids.has(line.slice(0, line.indexOf("\t"))));
  return rows.length ? `${rows.join("\n")}\n` : "";
}

/** JSON `text` without the whitespace between its tokens: strings (and their escapes) kept as they are. */
export function compactJson(text: string): string {
  let out = "", inString = false, escaped = false;
  for (const c of text) {
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c !== " " && c !== "\n" && c !== "\r" && c !== "\t") out += c;
  }
  return out;
}

/** A set as the page's library module carries it: its manifest, its catalog and its file names. */
export interface CarriedSet {
  manifest: string;
  catalog: string;
  files: string[];
}

/** Set `set` as the page carries it, `read` giving its files' text: whole when `keep` is null, else cut to the clip ids
 *  `keep` names (its catalog's rows and its clip files); the clip files' texts compacted, by file name. */
export function carried(set: string, names: readonly string[], read: (file: string) => string, keep: ReadonlySet<string> | null): { set: CarriedSet; clips: Record<string, string> } {
  const clipFiles = names.filter((f) => f.endsWith(".json") && !f.startsWith("_") && (!keep || keep.has(`${set}/${f.slice(0, -5)}`))).sort();
  const catalog = read("catalog.tsv");
  return {
    set: { manifest: read("_set.json"), catalog: keep ? cutCatalog(catalog, keep) : catalog, files: ["_set.json", "catalog.tsv", ...clipFiles] },
    clips: Object.fromEntries(clipFiles.map((f) => [f, compactJson(read(f))])),
  };
}

/** The clip ids a graph's or a recipe's JSON names: every "clip" (a state's, a blend point's) and every clip step's "id". */
export function clipsIn(doc: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(doc)) for (const x of doc) clipsIn(x, out);
  else if (doc && typeof doc === "object") {
    const o = doc as Record<string, unknown>;
    if (typeof o.clip === "string") out.add(o.clip);
    if (o.op === "clip" && typeof o.id === "string") out.add(o.id);
    for (const v of Object.values(o)) clipsIn(v, out);
  }
  return out;
}
