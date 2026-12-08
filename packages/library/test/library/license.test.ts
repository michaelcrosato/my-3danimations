// License compliance (WP-5.7): every set passes, with its open questions listed; a fixture for each failure fails
// with its reason (a source without an SPDX id, a license that doesn't fit its tier, a text not kept, a credited set
// without its credit, a clip from a tier the game didn't opt into, an unknown clip, local content in a shipped game);
// a composed clip's license is checked part by part, a CC0-1.0 part fitting any tier, and credited with each part; a
// game is credited only for the credited sets it uses, and the block says so: a CC BY credit with its source's URL, the
// license's URL and how m3a changed the clips (CC BY 4.0 §3(a)(1)), a CMU credit as its terms ask.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkGame, checkSets, creditsBlock, licenseUrl, type LibrarySource } from "../../src/index.ts";
import { directory, licenseText } from "../../src/node.ts";

const DIR = join(import.meta.dirname, "../../../../library/sets"), LIB = DIR, real = directory(DIR), text = licenseText(DIR);
const SETS = readdirSync(DIR).sort();

/** A small library in memory: each set's manifest fields and its clip names. */
function fake(sets: Record<string, { tier: string; credit?: string; sources: Record<string, { license?: string; audit?: string; url?: string }>; clips: string[] }>): LibrarySource {
  return {
    sets: () => Object.keys(sets),
    files: (s) => ["_set.json", "catalog.tsv", ...sets[s]!.clips.map((c) => `${c}.json`)],
    read: (s, f) => {
      if (f !== "_set.json") throw new Error(`fake library: ${s}/${f} isn't read`);
      const { clips: _clips, ...m } = sets[s]!;
      return JSON.stringify({ set: s, title: `${s} title`, ...m });
    },
  };
}
const kept = (id: string) => (["CC0-1.0", "CC-BY-4.0", "LicenseRef-CMU-Mocap"].includes(id) ? "the text" : null);
/** The lines a CC BY 4.0 credit of a library set adds after its own (with its source's URL when it has one). */
const CHANGED = "  Changed by m3a: cut into clips, each loop to one cycle, and retargeted to the humanoid profile.", BY_4 = "  License: https://creativecommons.org/licenses/by/4.0/";

describe("license compliance", () => {
  it("passes every set, lists the open questions, and credits the CC BY and CMU sets", () => {
    const r = checkSets(real, SETS, text);
    expect(r.findings.filter((f) => f.level === "fail")).toEqual([]);
    expect(r.ok).toBe(true);
    // Mesh2Motion's per-asset audit closed in WP-5.3 (D63): no question is open
    expect(r.findings).toEqual([]);
    // every CMU and 100STYLE set is credited, with its license and every clip it holds
    const count = (s: string) => readdirSync(join(LIB, s)).filter((f) => f.endsWith(".json") && !f.startsWith("_")).length;
    expect(r.credits.map((c) => [c.set, c.licenses, c.clips])).toEqual(SETS.filter((s) => s === "CMU_CURATED" || s.startsWith("STYLE100")).map((s) => [s, [s === "CMU_CURATED" ? "LicenseRef-CMU-Mocap" : "CC-BY-4.0"], count(s)]));
    expect(r.block).toMatch(/^Motion credits:\n- CMU motion capture, curated \(LicenseRef-CMU-Mocap\): CMU Graphics Lab/);
    // CMU's terms ask for its acknowledgment alone; each 100STYLE set gives its source's URL, the license's and the changes
    const cmu = r.credits.find((c) => c.set === "CMU_CURATED")!, walks = r.credits.find((c) => c.set === "STYLE100")!;
    expect([cmu.sources, cmu.changed, r.block.split("\n")[2]]).toEqual([[], "", "- 100STYLE walks (CC-BY-4.0): 100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0."]);
    expect(walks.sources).toEqual(["https://zenodo.org/records/8127870"]);
    expect(creditsBlock([walks]).split("\n")).toEqual(["Motion credits:", "- 100STYLE walks (CC-BY-4.0): 100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.", "  Source: https://zenodo.org/records/8127870", BY_4, CHANGED]);
  });
  it("gives a CC BY license's URL, and none for another", () => {
    expect(["CC-BY-4.0", "CC-BY-3.0", "CC0-1.0", "CC-BY-SA-4.0", "LicenseRef-CMU-Mocap"].map(licenseUrl)).toEqual(["https://creativecommons.org/licenses/by/4.0/", "https://creativecommons.org/licenses/by/3.0/", null, null, null]);
  });
  it("fails each set fixture with its reason", () => {
    const lib = fake({
      NOID: { tier: "cc0", sources: { a: {} }, clips: ["x"] },
      BADID: { tier: "cc0", sources: { a: { license: "CC0 1.0" } }, clips: ["x"] },
      MISFIT: { tier: "cc0", sources: { a: { license: "CC-BY-4.0" } }, clips: ["x"] },
      SHARE: { tier: "cc-by", credit: "someone", sources: { a: { license: "CC-BY-SA-4.0" } }, clips: ["x"] },
      UNKEPT: { tier: "cc0", sources: { a: { license: "MIT" } }, clips: ["x"] },
      UNCREDITED: { tier: "cc-by", sources: { a: { license: "CC-BY-4.0" } }, clips: ["x"] },
      NOSOURCE: { tier: "cc0", sources: {}, clips: ["x"] },
    });
    const by = (set: string) => checkSets(lib, [set], kept).findings.filter((f) => f.level === "fail").map((f) => f.message);
    expect(by("NOID")).toEqual(["no SPDX license id (license)"]);
    expect(by("BADID")).toEqual(['"CC0 1.0" isn\'t an SPDX id (or a LicenseRef-)', "CC0 1.0's text isn't kept in library/LICENSES/CC0 1.0.txt"]);
    expect(by("MISFIT")).toEqual(["CC-BY-4.0 doesn't fit the cc0 tier (D10): move the set, or the source"]);
    expect(by("SHARE")).toEqual(["CC-BY-SA-4.0 doesn't fit the cc-by tier (D10): move the set, or the source", "CC-BY-SA-4.0's text isn't kept in library/LICENSES/CC-BY-SA-4.0.txt"]);
    expect(by("UNKEPT")).toEqual(["MIT doesn't fit the cc0 tier (D10): move the set, or the source", "MIT's text isn't kept in library/LICENSES/MIT.txt"]);
    expect(by("UNCREDITED")).toEqual(["a cc-by set must say how to credit it (credit)"]);
    expect(by("NOSOURCE")).toEqual(["no sources, so no license"]);
    expect(checkSets(lib, ["NOPE"], kept).findings[0]!.message).toMatch(/^no set "NOPE" in the library/);
  });
  it("checks a composed clip's license part by part: each an SPDX id with its text kept, fitting the tier (CC0-1.0 any)", () => {
    const lib = fake({
      MIXED: { tier: "cc-by", credit: "someone", sources: { a: { license: "CC0-1.0 AND CC-BY-4.0", url: "https://example.org/a" } }, clips: ["x"] },
      ODD: { tier: "cc-by", credit: "someone", sources: { a: { license: "CC0-1.0 AND LicenseRef-X" } }, clips: ["x"] },
      SPACED: { tier: "cc-by", credit: "someone", sources: { a: { license: "CC-BY-4.0 AND CC0 1.0" } }, clips: ["x"] },
      ALONE: { tier: "cc-by", credit: "someone", sources: { a: { license: "CC0-1.0" } }, clips: ["x"] },
    });
    const by = (set: string) => checkSets(lib, [set], kept).findings.filter((f) => f.level === "fail").map((f) => f.message);
    // both texts kept, each part fits: it passes, credited with each part
    const mixed = checkSets(lib, ["MIXED"], kept);
    // its source's URL, and CC BY's URL alone (CC0 asks nothing)
    expect([mixed.findings, mixed.credits.map((c) => c.licenses), mixed.block]).toEqual([[], [["CC-BY-4.0", "CC0-1.0"]], ["Motion credits:", "- MIXED title (CC-BY-4.0, CC0-1.0): someone", "  Source: https://example.org/a", BY_4, CHANGED].join("\n")]);
    // a part that doesn't fit, or isn't an id, fails alone
    expect(by("ODD")).toEqual(["LicenseRef-X doesn't fit the cc-by tier (D10): move the set, or the source", "LicenseRef-X's text isn't kept in library/LICENSES/LicenseRef-X.txt"]);
    expect(by("SPACED")).toEqual(['"CC0 1.0" isn\'t an SPDX id (or a LicenseRef-)', "CC0 1.0's text isn't kept in library/LICENSES/CC0 1.0.txt"]);
    // a CC0 source alone is a cc0 set's, as before
    expect(by("ALONE")).toEqual(["CC0-1.0 doesn't fit the cc-by tier (D10): move the set, or the source"]);
  });
  it("checks a game: its clips from the tiers it opted into, no local content shipped, credits for what it uses", () => {
    const lib = fake({
      FREE: { tier: "cc0", sources: { a: { license: "CC0-1.0" } }, clips: ["walk", "run"] },
      STYLE: { tier: "cc-by", credit: "Style by someone, CC BY 4.0.", sources: { a: { license: "CC-BY-4.0" } }, clips: ["strut", "sway"] },
      MINE: { tier: "local", sources: { a: { license: "LicenseRef-Mine" } }, clips: ["dance"] },
    });
    const fails = (g: Parameters<typeof checkGame>[1]) => checkGame(lib, g, (id) => (id === "LicenseRef-Mine" ? "mine" : kept(id))).findings.filter((f) => f.level === "fail").map((f) => `${f.where}: ${f.message}`);
    // the default pack: CC0 alone, nothing to credit
    const free = checkGame(lib, { clips: ["FREE/walk"] }, kept);
    expect([free.ok, free.credits, free.block]).toEqual([true, [], "Motion: CC0 clips from the m3a library; no credit is owed."]);
    expect(fails({ clips: ["STYLE/strut"] })).toEqual(["STYLE/strut: STYLE is a cc-by set and this game opts into cc0: opt in, or use a clip from those tiers"]);
    expect(fails({ clips: ["FREE/fly"] })).toEqual(['FREE/fly: no clip "FREE/fly" in the library']);
    expect(fails({ tiers: ["cc0", "local"], clips: ["MINE/dance"] })).toEqual([
      "MINE: local content never ships (D10): drop it, or mark the manifest ships: false for a game that stays on this machine",
      "tiers: a shipped game opts into local: local content never ships (D10)",
    ]);
    expect(fails({ tiers: ["cc0", "local"], clips: ["MINE/dance"], ships: false })).toEqual([]);
    expect(fails({ tiers: ["cc0", "gold" as never] })).toEqual(['tiers: no tier "gold"; the tiers are cc0, cc-by, cmu, local']);
    // credited only for the credited sets it uses, by how many of their clips
    const styled = checkGame(lib, { tiers: ["cc0", "cc-by"], clips: ["FREE/walk", "STYLE/strut"] }, kept);
    expect(styled.credits.map((c) => [c.set, c.clips])).toEqual([["STYLE", 1]]);
    expect(styled.block).toBe(["Motion credits:", "- STYLE title (CC-BY-4.0): Style by someone, CC BY 4.0.", BY_4, CHANGED].join("\n"));
    // listing no clips uses every set of its tiers
    expect(checkGame(lib, { tiers: ["cc0", "cc-by"] }, kept).credits.map((c) => [c.set, c.clips])).toEqual([["STYLE", 2]]);
    // credits in a row that share their notes give them once, naming how many; a credit of the shape before 0.65 (no
    // sources, no change note) still prints, with its license's URL
    const walks = { set: "STYLE100", title: "100STYLE walks", tier: "cc-by" as const, licenses: ["CC-BY-4.0"], credit: "100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.", clips: 2, sources: ["https://zenodo.org/records/8127870"], changed: CHANGED.slice("  Changed by m3a: ".length, -1) };
    const runs = { ...walks, set: "STYLE100_RUN", title: "100STYLE runs" };
    expect(creditsBlock([walks, runs]).split("\n")).toEqual(["Motion credits:", "- 100STYLE walks (CC-BY-4.0): 100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.", "- 100STYLE runs (CC-BY-4.0): 100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.", "  Source (the 2 above): https://zenodo.org/records/8127870", BY_4.replace("License", "License (the 2 above)"), CHANGED.replace("m3a:", "m3a (the 2 above):")]);
    expect(creditsBlock([{ set: "X", title: "T", tier: "cc-by", licenses: ["CC-BY-4.0"], credit: "c", clips: 1 }]).split("\n")).toEqual(["Motion credits:", "- T (CC-BY-4.0): c", BY_4]);
    // a credit owing no notes between two that share theirs: the two are listed together, their notes once
    const cmu = { set: "CMU_CURATED", title: "CMU", tier: "cmu" as const, licenses: ["LicenseRef-CMU-Mocap"], credit: "CMU Graphics Lab", clips: 1 };
    expect(creditsBlock([walks, cmu, runs]).split("\n").slice(1, 4)).toEqual(["- 100STYLE walks (CC-BY-4.0): 100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.", "- 100STYLE runs (CC-BY-4.0): 100STYLE by Ian Mason, Sebastian Starke and Taku Komura, CC BY 4.0.", "  Source (the 2 above): https://zenodo.org/records/8127870"]);
    expect(creditsBlock([walks, cmu, runs]).split("\n").at(-1)).toBe("- CMU (LicenseRef-CMU-Mocap): CMU Graphics Lab");
    expect(creditsBlock([])).toMatch(/no credit is owed/);
  });
});
