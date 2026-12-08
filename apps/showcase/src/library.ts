// The showcase's library (WP-F.24): @m3a/library's Library over the sets the page carries (the gallery's source, from
// this app's cut `virtual:m3a-library`) at game.json's tiers, cc0 and cc-by. It doesn't check the sets against the lock
// or their content ids: a set cut to a few clips would fail both, and the build checked the whole library in Node
// before cutting it (vite.config.ts). A clip comes from it by id, or from a file the tools wrote (a compiled recipe's),
// with the rest it was made on.
import { parseClip, type Clip, type Rest } from "@m3a/core";
import { Library, type Tier } from "@m3a/library";
import { source, warnings } from "../../gallery/src/library.ts";

/** The tiers the page opens, as its game.json opts in to them. */
export const SHOWCASE_TIERS: readonly Tier[] = ["cc0", "cc-by"];

const libraries = new Map<string, Library>();

/** The library at `tiers` (game.json's by default), one per set of tiers. */
export function showcaseLibrary(tiers: readonly Tier[] = SHOWCASE_TIERS): Library {
  const key = tiers.join(",");
  let lib = libraries.get(key);
  if (!lib) libraries.set(key, (lib = new Library(source, { tiers, warn: (m) => warnings.to.push(m) })));
  return lib;
}

/** A clip from its text (a compiled recipe's file) and the rest its source was made on: its own set's, else the set's
 *  its provenance names, else the first set's that has that source. */
export function clipFromText(text: string): { clip: Clip; rest: Rest } {
  const clip = parseClip(text), lib = showcaseLibrary(), sets = source.sets().sort(), setOf = (id: unknown) => (typeof id === "string" ? id.split("/")[0]! : "");
  for (const s of [setOf(clip.id), setOf(clip.provenance.orig), ...sets].filter((x) => sets.includes(x))) {
    const src = lib.about(s).sources[clip.restSrc];
    if (src) return { clip, rest: src.rest };
  }
  throw new Error(`showcase: ${clip.id} names rest "${clip.restSrc}", which no set the page carries has`);
}
