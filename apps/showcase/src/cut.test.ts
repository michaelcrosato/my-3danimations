// The showcase's library cut (WP-F.24): a catalog cut to the clips kept (rows whole, in order), a clip file compacted
// to the same JSON value, a set carried whole or cut, and the clips the demo graph and the recipe name.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { carried, clipsIn, compactJson, cutCatalog } from "./cut.ts";

const ROOT = join(import.meta.dirname, "../../.."), APP = join(import.meta.dirname, "..");
const read = (set: string) => (f: string) => readFileSync(join(ROOT, "library/sets", set, f), "utf8");

describe("showcase library cut", () => {
  it("keeps the catalog rows of the clips kept, whole and in order", () => {
    const tsv = "A/x\t1\tloop\nA/y\t2\tonce\nA/z\t3\tloop\n";
    expect(cutCatalog(tsv, new Set(["A/z", "A/x"]))).toBe("A/x\t1\tloop\nA/z\t3\tloop\n");
    expect(cutCatalog(tsv, new Set(["A/q"]))).toBe("");
  });

  it("compacts a clip file to the same value, its strings untouched", () => {
    const text = read("MESH2MOTION")("Dance_Charleston.json");
    expect(JSON.parse(compactJson(text))).toEqual(JSON.parse(text));
    expect(compactJson('{ "a b": "c \\" d" ,\n "e": [1, 2] }')).toBe('{"a b":"c \\" d","e":[1,2]}');
    expect(compactJson(text).length).toBeLessThan(text.length);
  });

  it("carries a set whole, or cut to the clips kept", () => {
    const names = readdirSync(join(ROOT, "library/sets/STYLE100")), whole = carried("STYLE100", names, read("STYLE100"), null);
    const cut = carried("STYLE100", names, read("STYLE100"), new Set(["STYLE100/Neutral_Walk", "MESH2MOTION/Idle_A"]));
    expect(Object.keys(cut.clips)).toEqual(["Neutral_Walk.json"]);
    expect(cut.set.files).toEqual(["_set.json", "catalog.tsv", "Neutral_Walk.json"]);
    expect(cut.set.catalog.trim().split("\n").map((l) => l.split("\t")[0])).toEqual(["STYLE100/Neutral_Walk"]);
    expect(cut.set.manifest).toBe(whole.set.manifest);
    expect(Object.keys(whole.clips).length).toBe(whole.set.catalog.trim().split("\n").length);
  });

  it("finds the clips the demo graph and the recipe name", () => {
    const doc = (p: string) => JSON.parse(readFileSync(p, "utf8")) as unknown;
    expect([...clipsIn(doc(join(APP, "demo/Showcase_Locomotion.json")))].sort()).toEqual(["MESH2MOTION/Death_A", "MESH2MOTION/Fighting_Right_Jab", "MESH2MOTION/Help_Two_Arms", "MESH2MOTION/Idle_A", "MESH2MOTION/Idle_Shield_Break", "MESH2MOTION/Jump_2", "STYLE100/Neutral_Walk", "STYLE100_RUN/Neutral_Run"]);
    expect([...clipsIn(doc(join(ROOT, "spec/recipes/Big_Walk.json")))]).toEqual(["STYLE100/Neutral_Walk"]);
  });
});
