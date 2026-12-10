// The opt-in packs (D10, WP-7.4): the default pack holds the CC0 sets alone; a game that installs `@m3a/library-cc-by`
// beside it and opts in to cc-by sees that pack's sets, verified against the pack's own lock, and its license text; one
// that opts in to a tier whose pack isn't installed is told the install that brings it, and a set of a pack it lacks is
// refused naming that pack (the lock npm run pack writes names them). Laid out as npm installs them, in a temporary
// node_modules whose sets link to the repository's.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { LibraryError, packHint, type LibraryLock } from "../../src/index.ts";
import { installedPacks, licenseText, openLibrary, packLock, withPacks } from "../../src/node.ts";

const LIB = join(import.meta.dirname, "../../../../library"), LOCK = JSON.parse(readFileSync(join(LIB, "sets.lock.json"), "utf8")) as LibraryLock;
const base = mkdtempSync(join(tmpdir(), "m3a-packs-")), mods = join(base, "node_modules/@m3a");
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** A package as npm installs it: its package.json, its sets linked to the repository's, their lock and license texts. */
function installed(name: string, sets: string[], licenses: string[]): string {
  const dir = join(mods, name);
  mkdirSync(join(dir, "sets"), { recursive: true });
  mkdirSync(join(dir, "LICENSES"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `@m3a/${name}`, version: "0.0.0" }));
  for (const s of sets) symlinkSync(join(LIB, "sets", s), join(dir, "sets", s));
  writeFileSync(join(dir, "sets.lock.json"), JSON.stringify({ sets: Object.fromEntries(sets.map((s) => [s, LOCK.sets[s]])), aliases: {} }));
  for (const l of licenses) writeFileSync(join(dir, "LICENSES", `${l}.txt`), readFileSync(join(LIB, "LICENSES", `${l}.txt`)));
  return join(dir, "sets");
}
const dir = installed("library", ["QUATERNIUS_3D2DGE"], ["CC0-1.0"]), cc = installed("library-cc-by", ["STYLE100_IDLE"], ["CC-BY-4.0"]);
// the library's Node entry as the default pack installs it: packs are found from there
const from = join(mods, "library/dist/node.js");

describe("the opt-in packs", () => {
  it("finds an installed pack beside the library, and none from the repository", () => {
    expect(installedPacks(from)).toEqual({ "cc-by": cc });
    expect(installedPacks()).toEqual({});
  });
  it("shows the pack's sets to a game that opts in, verified against the pack's lock, and only then", () => {
    const packs = installedPacks(from), all = openLibrary({ dir, packs, tiers: ["cc0", "cc-by"] });
    expect(all.sets().map((s) => [s.set, s.tier])).toEqual([["QUATERNIUS_3D2DGE", "cc0"], ["STYLE100_IDLE", "cc-by"]]);
    expect(() => all.verify()).not.toThrow();
    const id = all.catalog("STYLE100_IDLE")[0]!.id;
    expect(all.clip(id).tier).toBe("cc-by");
    expect(openLibrary({ dir, packs }).sets().map((s) => s.set)).toEqual(["QUATERNIUS_3D2DGE"]);
    expect(withPacks(dir, [cc]).sets().sort()).toEqual(["QUATERNIUS_3D2DGE", "STYLE100_IDLE"]);
    // a pack's file that isn't what its lock says is named
    const lock = { sets: { ...LOCK.sets, STYLE100_IDLE: { ...LOCK.sets.STYLE100_IDLE!, files: { ...LOCK.sets.STYLE100_IDLE!.files, [`${id.split("/")[1]}.json`]: "0".repeat(64) } } } };
    expect(() => openLibrary({ dir, packs, tiers: ["cc0", "cc-by"], lock }).clip(id)).toThrow(/STYLE100_IDLE doesn't match its lock/);
  });
  it("keeps each pack's license text, and names the install for a tier no installed set holds", () => {
    expect(licenseText(dir, [cc])("CC-BY-4.0")).toMatch(/Attribution 4\.0/);
    expect(licenseText(dir, [])("CC-BY-4.0")).toBeNull();
    const said: string[] = [];
    openLibrary({ dir, packs: installedPacks(from), tiers: ["cc0", "cc-by", "cmu"], warn: (m) => said.push(m) });
    expect(said).toEqual(["library: no cmu set is installed: the cmu sets ship apart from the CC0 default pack (D10); add the m3a-library-cmu tarball npm run pack writes to the install (m3a's README, \"Use it\"), or npm install @m3a/library-cmu once published"]);
    // the repository's library holds every tier: nothing to install
    said.length = 0;
    openLibrary({ dir: join(LIB, "sets"), packs: {}, tiers: ["cc0", "cc-by", "cmu"], warn: (m) => said.push(m) });
    expect(said).toEqual([]);
  });
  it("names the pack that holds a set this install lacks, from the lock npm run pack writes (packLock), and no pack for any other set", () => {
    // the default pack alone, its lock as npm run pack writes it: its sets', and the sets the opt-in packs hold
    const tiers = { QUATERNIUS_3D2DGE: "cc0", STYLE100_IDLE: "cc-by", CMU_CURATED: "cmu" } as const, lock = packLock(LOCK, ["QUATERNIUS_3D2DGE"], tiers);
    expect([Object.keys(lock.sets), lock.aliases, lock.elsewhere]).toEqual([["QUATERNIUS_3D2DGE"], {}, { CMU_CURATED: "cmu", STYLE100_IDLE: "cc-by" }]);
    expect(packLock(LOCK, ["STYLE100_IDLE"], tiers).elsewhere).toEqual({ CMU_CURATED: "cmu" }); // a cc0 set is the default pack's, always there
    const alone = join(base, "alone"), id = openLibrary({ dir: join(LIB, "sets"), tiers: ["cc0", "cc-by"] }).catalog("STYLE100_IDLE")[0]!.id;
    mkdirSync(join(alone, "sets"), { recursive: true });
    symlinkSync(join(LIB, "sets/QUATERNIUS_3D2DGE"), join(alone, "sets/QUATERNIUS_3D2DGE"));
    writeFileSync(join(alone, "sets.lock.json"), JSON.stringify(lock));
    const lib = openLibrary({ dir: join(alone, "sets"), packs: {}, tiers: ["cc0", "cc-by"], warn: () => undefined });
    expect(["STYLE100_IDLE", "CMU_CURATED", "QUATERNIUS_3D2DGE", "NOPE", "constructor"].map((s) => lib.missingPack(s))).toEqual(["cc-by", "cmu", null, null, null]);
    expect(() => lib.clip(id)).toThrow(new LibraryError("E_NO_SET", `library: no set "STYLE100_IDLE" in this install: it is a cc-by set; ${packHint("cc-by")}`));
    expect(packHint("cc-by")).toBe("the cc-by sets ship apart from the CC0 default pack (D10); add the m3a-library-cc-by tarball npm run pack writes to the install (m3a's README, \"Use it\"), or npm install @m3a/library-cc-by once published");
    expect(() => lib.about("NOPE")).toThrow('library: no set "NOPE"; the sets are QUATERNIUS_3D2DGE');
    // with the pack installed, its set is the library's: nothing is missing, and its clip verifies against the pack's lock
    const both = openLibrary({ dir: join(alone, "sets"), packs: { "cc-by": cc }, tiers: ["cc0", "cc-by"] });
    expect([both.missingPack("STYLE100_IDLE"), both.missingPack("CMU_CURATED"), both.clip(id).tier]).toEqual([null, "cmu", "cc-by"]);
  });
});
