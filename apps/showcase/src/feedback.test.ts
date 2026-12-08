// The showcase's feedback text (WP-F.24): a visitor's marks kept and restored only while their clip's motion stands,
// the issue's title and body (the lists in words, then the m3a.review/1 file with no decision and a task for each clip
// that looks off), the link under 6,000 characters (a longer one says to paste), and the round trip: the file the page
// writes is one `npm run intake -- feedback` takes (its notes one line with no control or format character, at the
// longest and in emoji too), and what it writes is each note as typed, inert in Markdown.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TIERS } from "@m3a/library";
import { openLibrary } from "@m3a/library/node";
import { intake } from "@m3a/tools";
import { applyFeedback, jsonIn, refusal } from "../../../tools/intake/feedback.ts";
import { NEW_ISSUE } from "./config.ts";
import { cleanNote, feedbackText, issueLink, NOTE_MAX, refOf, restore, saved, TOO_LONG, URL_MAX, type Mark } from "./feedback.ts";

const lib = openLibrary({ tiers: TIERS, warn: () => {} });
const shown = ["MESH2MOTION/Dance_Charleston", "MESH2MOTION/Jump_2", "STYLE100/Neutral_Walk"].map((id) => ({ id, hash: intake.motionHash(lib.clip(id).clip) }));

describe("showcase feedback", () => {
  it("keeps a note to one line of at most 280 characters, with no control or format character and no backtick", () => {
    expect(cleanNote("  lands\n\ttoo `soft`  ")).toBe("lands too 'soft'");
    expect(cleanNote("a\u202eb\u200dc\u001b[0m\u00ad")).toBe("abc [0m");
    expect([...cleanNote("é".repeat(400))].length).toBe(NOTE_MAX);
  });

  it("restores a kept verdict only while its clip's motion hash stands", () => {
    const marks: Record<string, Mark> = { [shown[0]!.id]: { as: "right", note: "" }, [shown[1]!.id]: { as: "off", note: "floaty" } };
    const kept = JSON.stringify(saved(marks, shown));
    expect(restore(kept, shown)).toEqual(marks);
    const moved = shown.map((s, i) => (i === 1 ? { ...s, hash: "0".repeat(64) } : s));
    expect(restore(kept, moved)).toEqual({ [shown[0]!.id]: marks[shown[0]!.id] });
    expect(restore("not json", shown)).toEqual({});
  });

  it("writes the title, the lists and a review file with no decision and a task for each clip that looks off", () => {
    const f = feedbackText({ [shown[1]!.id]: { as: "off", note: "the landing <floats>" }, [shown[0]!.id]: { as: "right", note: "" } }, shown, "2026-12-08", "m3a 0.0.0 · abc");
    expect(f.title).toBe("Showcase feedback: 1 look off, 1 look right");
    // the note goes as typed: the intake, which writes the Markdown, makes it inert (the round trip below)
    expect(f.review).toEqual({ schema: "m3a.review/1", by: "a showcase visitor", date: "2026-12-08", decisions: [], proposals: [{ kind: "task", text: `\`${refOf(shown[1]!)}\` (a showcase visitor: looks off): the landing <floats>` }] });
    expect(refOf(shown[1]!)).toMatch(/^MESH2MOTION\/Jump_2@[0-9a-f]{12}$/);
    expect(f.body).toContain("**Looks off**\n- `MESH2MOTION/Jump_2`: the landing &lt;floats>");
    expect(f.body).toContain("**Looks right**\n- `MESH2MOTION/Dance_Charleston`");
    expect(f.body.indexOf("<details>")).toBeGreaterThan(f.body.indexOf("**Looks right**"));
  });

  it("is taken by the intake's feedback command, through an issue's CRLF body, and written inert", async () => {
    const marks = { [shown[0]!.id]: { as: "off", note: "🕺".repeat(NOTE_MAX) }, [shown[1]!.id]: { as: "off", note: "the landing <floats>\u202e\n- *two*" }, [shown[2]!.id]: { as: "off", note: "" } } as const;
    const f = feedbackText(marks, shown, "2026-12-08", "s");
    const json = jsonIn(f.body.replace(/\n/g, "\r\n"));
    expect(json).not.toBeNull();
    expect(JSON.parse(json!)).toEqual(f.review);
    expect(refusal(json!, lib)).toBeNull();
    const dir = mkdtempSync(join(tmpdir(), "m3a-showcase-feedback-"));
    try {
      const added = (await applyFeedback(json!, dir, true)).added.join("\n").replace(/\n {2}/g, " ");
      expect(added).toContain(`\`${refOf(shown[1]!)}\` (a showcase visitor: looks off): the landing &lt;floats&gt; \\- \\*two\\*`);
      expect(added.endsWith(`\`${refOf(shown[2]!)}\` (a showcase visitor: looks off)`)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("links a new issue under 6,000 characters, with no labels; a longer one says to paste the copied text", () => {
    const one = feedbackText({ [shown[0]!.id]: { as: "off", note: "a note" } }, shown, "2026-12-08", "s"), link = issueLink(one.title, one.body);
    expect(link.whole).toBe(true);
    expect(link.url.startsWith(`${NEW_ISSUE}?title=`)).toBe(true);
    expect(link.url).not.toContain("labels=");
    expect(new URL(link.url).searchParams.get("body")).toBe(one.body);
    const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`S/C${i}`, { as: "off" as const, note: "w ".repeat(140) }]));
    const all = Array.from({ length: 12 }, (_, i) => ({ id: `S/C${i}`, hash: "a".repeat(64) })), long = feedbackText(many, all, "2026-12-08", "s"), cut = issueLink(long.title, long.body);
    expect(cut.whole).toBe(false);
    expect(cut.url.length).toBeLessThanOrEqual(URL_MAX);
    expect(new URL(cut.url).searchParams.get("body")).toBe(TOO_LONG);
  });
});
