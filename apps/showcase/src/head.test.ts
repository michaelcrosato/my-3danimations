// The showcase's <head> as 52in1's catalogue reads it (AI Hub Catalogue v1, WP-F.24): <html lang="en">, <meta charset>
// first, then the title, description, theme colour and icon, the hub's tags in their order, and the game-lines block,
// all before any other script or style; every line the page shows is in that block; every link out opens a new tab;
// no path starts at the site's root. 52in1's own checker runs on the package (`npm run showcase -- package --checker`).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const APP = join(import.meta.dirname, ".."), HTML = readFileSync(join(APP, "index.html"), "utf8");
const head = HTML.slice(HTML.indexOf("\n<head>") + 1, HTML.indexOf("</head>"));
/** 52in1's fixed tag list (catalogue.md). */
const TAGS = "2d, 2.5d, 3d, pixel art, low-poly, retro, first-person, third-person, top-down, side-scrolling, isometric, rail-shooter, arcade, story, exploration, open world, sandbox, combat, boss fights, stealth, physics, vehicles, demolition, turn-based, action-rpg, dungeon crawler, loot, tycoon, procedural, party, music, educational, cozy, comedy, space, sci-fi, fantasy, military, crime, co-op, versus, race, touch, gamepad, vr".split(", ");
const HUB = ["catalogue", "type", "genre", "tags", "controls", "model", "effort", "harness", "session"];
const meta = (name: string) => new RegExp(`<meta name="${name}" content="([^"]*)">`).exec(head)?.[1];
const lines = JSON.parse(/<script type="application\/json" id="game-lines">([\s\S]*?)<\/script>/.exec(head)![1]!) as { version: number; language: string; names: string[]; brief: string; lines: Record<string, string | Record<string, string>> };

describe("showcase head (52in1's catalogue)", () => {
  it("opens with <html lang=\"en\"> and <meta charset> first in <head>, in the first 1,024 bytes", () => {
    expect(HTML.startsWith("<!doctype html>")).toBe(true);
    expect(HTML).toContain('<html lang="en">');
    expect(head.replace("<head>", "").trimStart().startsWith('<meta charset="utf-8">')).toBe(true);
    expect(Buffer.byteLength(HTML.slice(0, HTML.indexOf('<meta charset="utf-8">') + 22))).toBeLessThanOrEqual(1024);
  });

  it("names the page, says what it is and gives a colour and an icon", () => {
    expect(/<title>([^<]*)<\/title>/.exec(head)?.[1]).toBe("m3a — Character animation for AI agents");
    expect(meta("description")!.length).toBeLessThanOrEqual(200);
    expect(meta("theme-color")).toMatch(/^#[0-9a-f]{6}$/i);
    const icon = /<link rel="icon" href="([^"]+)">/.exec(head)?.[1];
    expect(icon).toMatch(/^data:image\//);
    expect(icon!.length).toBeLessThanOrEqual(32 * 1024);
  });

  it("gives the hub's tags in order, each once, from its lists", () => {
    const at = HUB.map((n) => head.indexOf(`<meta name="hub:${n}"`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(head.match(/name="hub:/g)!.length).toBe(HUB.length);
    expect([meta("hub:catalogue"), meta("hub:type"), meta("hub:genre"), meta("hub:session")]).toEqual(["1", "Tool", "Tech Demo", "0"]);
    const tags = meta("hub:tags")!.split(", ");
    expect(tags.length).toBeGreaterThanOrEqual(2);
    expect(tags.length).toBeLessThanOrEqual(5);
    expect(tags.filter((t) => !TAGS.includes(t))).toEqual([]);
    const controls = meta("hub:controls")!;
    expect(controls.length).toBeLessThanOrEqual(160);
    expect(controls.split("; ").every((c) => /^(tap|click|drag|space|tap or click|drag to)\b/i.test(c))).toBe(true);
    expect(["low", "medium", "high", "xhigh", "max", "ultra"]).toContain(meta("hub:effort"));
  });

  it("puts every tag and the game-lines block before any other script or style", () => {
    const linesAt = head.indexOf('id="game-lines"'), firstOther = Math.min(...[/<script(?! type="application\/json" id="game-lines")/g, /<style/g, /<link rel="stylesheet"/g].map((re) => head.search(re)).filter((i) => i >= 0), Infinity);
    expect(linesAt).toBeGreaterThan(head.indexOf('<meta name="hub:session"'));
    expect(head.indexOf("<script")).toBe(head.lastIndexOf("<script", linesAt));
    expect(firstOther).toBe(Infinity);
    expect(HTML.indexOf('<script type="module"')).toBeGreaterThan(HTML.indexOf("</head>"));
  });

  it("holds every line the page shows, each plain text, in English", () => {
    expect([lines.version, lines.language, Array.isArray(lines.names), lines.brief.length > 0]).toEqual([1, "en", true, true]);
    const ids = Object.keys(lines.lines);
    expect(ids.filter((id) => !/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(id))).toEqual([]);
    expect(JSON.stringify(lines.lines)).not.toContain("<");
    const used = new Set([...HTML.matchAll(/data-line(?:-label|-placeholder)?="([^"]+)"/g)].map((m) => m[1]!));
    for (const f of readdirSync(join(APP, "src")).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
      for (const m of readFileSync(join(APP, "src", f), "utf8").matchAll(/\bt\(\s*"([a-z0-9_.]+)"/g)) used.add(m[1]!);
    }
    expect([...used].filter((id) => !(id in lines.lines))).toEqual([]);
  });

  it("opens every link out in a new tab, and starts no path at the site's root", () => {
    const out = [...HTML.matchAll(/<a\b[^>]*href="https?:[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(out.length).toBeGreaterThan(0);
    expect(out.filter((a) => !/target="_blank"/.test(a) || !/rel="noopener"/.test(a))).toEqual([]);
    expect(HTML.match(/\s(?:src|href|poster)="\/[^/]/g)).toBeNull();
  });
});
