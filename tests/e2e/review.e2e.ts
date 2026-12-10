// e2e `review` (WP-8.2b): a scratch checkout (one library set, its lock, the feedback log; packages/tools/test/
// review-helpers.ts) and its local store with planted submissions (two clips that improve a library clip, a recipe, and
// one still being checked), its queue exported with `m3a review export`; the gallery built by Vite and its review page
// opened headless at a phone's viewport (390x844, touch) on that file. Every row's pictures are drawn by the tools on
// the page; decisions are made by touch (one by one, a batch, a toggle), kept across a reload, and exported through the
// share sheet (and as a download, the same bytes). `m3a review ingest` applies the file to the scratch store and the
// scratch copy of the clips: the right states and files change; again, no byte changes; a queued clip edited through
// the writer, then ingested: refused as stale, no byte changes. Each card plays its clip in place (WP-F.11), by touch at
// that viewport on WebGL 2: a sampled clip's, a submitted clip's and a compiled recipe's, on the gallery's stage, its
// canvas's frames changing as Playwright's clock runs and the clip's time going on by as much; one card at a time on
// one stage (one WebGL context): starting another stops the first, Stop takes it out (the page then draws no frame,
// three's own loop included), and playing decides nothing. Each card's gallery link is the gallery's own route for its
// clip (a submission's: the clip it improves), and opens it in a new tab, playing. A build bundles a queue only when
// M3A_REVIEW_QUEUE asks, and its page opens that one at load, or the batch a link names (?queue=NAME); a build that
// names no batches (M3A_REVIEW_BATCHES unset, as `npm run gallery` at a desk) carries the committed batches of library
// clips alone, the newest of each gate (G8's), and one asked for none (`none`, the review page's other builds here)
// carries none; opening a queue at load decides nothing. The page's guide (WP-F.12) is open on a first visit, says in
// plain words what a review is for (how agents choose clips by their words and numbers, never watching them play; what
// the sensors check and what only the reviewer can, and what a card's PASS, WARN or FAIL means; Approve, Flag, a
// "task:" or "threshold:" note; Export and send the file back), and stays closed once closed, closed before the page's
// script runs; each card says what its clip should show, its description its file's, loop or once and its length, its
// travel its facts' (a submission's measured on the page) (G8's batch too, screenshot check-output/review/guide.png:
// the guide and the first card), deciding nothing.
// The contributor page, unlinked, says it isn't linked to the hosted intake, reaches no other origin and carries no secret; built linked
// to the intake Worker (run in this process on a stand-in D1, at an origin of its own, GitHub's sign-in stood in for,
// D156, its authorize page one the human taps), it words a failed sign-in's code only in a tab that started a sign-in
// or finished one (Back to GitHub after signing in: `used`; signed out: nothing), in words of its own for `expired` and
// `used`, and an unknown code (`constructor` and `__proto__` among them) as `github`'s. Signed in, it gets a pairing
// code, which it calls a password, and the agent's two commands: one sends the code with the agent's key (32 or more
// visible characters, no spaces; it never reaches the page, and the pair answers its SHA-256), and one, run here
// with Node alone on its PATH, prints the first 12 hex digits of the key's SHA-256 and nothing else. The code stays on
// screen when the human taps "It ran" too early, and through a key list that fails (the Worker's 500: the session is
// kept); once the key comes, of two keys added by codes the list marks only the one this code added, and once it is
// revoked says only that. Signing out ends a code under way on the Worker too; a sign-out the intake didn't confirm
// says how to end it (sign in and out again, which does). A key list the Worker answers 401 (the session's hour is up)
// ends the session and drops the code. Screenshots go to check-output/review/, not committed.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { build } from "vite";
import { serialize, type Clip } from "../../packages/core/src/index.ts";
import { mps } from "../../packages/library/src/index.ts";
import type { Queue, ReviewFile } from "../../packages/tools/src/intake/index.ts";
import { nodeReviewHost } from "../../packages/tools/src/node/intake.ts";
import { seedKey, testEnv } from "../../packages/tools/test/intake-d1.ts";
import { serve as serveWorker } from "../../services/intake/src/worker.ts";
import { Registry } from "../../packages/tools/src/registry/index.ts";
import { REVIEW } from "../../packages/tools/src/tools/index.ts";
import { QUEUE_FILE } from "../../packages/tools/src/tools/review.ts";
import { checkout, libraryClip, ROOT, SET, TODAY, type Checkout } from "../../packages/tools/test/review-helpers.ts";

const SITE = join(ROOT, ".cache/review-site"), LINKED = join(ROOT, ".cache/review-site-linked"), OUT = join(ROOT, "check-output/review");
const ORIGIN = "http://localhost:4177", TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css" };
const PAGE = "/src/review/", CONTRIBUTORS = "/src/contributors/";

type Row = { id: string; ref: string; as: string | null; note: string };
type Playing = { id: string; clip: string; time: number; dur: number; loop: boolean; backend: string; stages: number };
type State = {
  source: string; batch: string | null; batches: string[]; problem: string; error: string | null; submissions: Row[]; clips: Row[]; selected: string[]; decided: number; pictures: number;
  playing: string | null; player: Playing | null; playError: string | null; said: string;
};
type Handle = {
  ready: boolean; state(): State; described(): Promise<number>; drawn(): Promise<number>; commands(): string[]; export(how?: string): Promise<{ how: string; name: string; text: string }>; actions(): { tool: string | null }[];
  frame(): Promise<{ lit: number; backend: string } | null>; review(): { decisions: unknown[] } | null;
};
type Win = { __m3a: Handle; __shared?: { name: string; text: string }; __M3A_TOOLS__: { list(): { name: string }[] } };

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
test.describe.configure({ mode: "serial" });

let co: Checkout, q: Queue;
const reg = new Registry(REVIEW), review = (args: object) => reg.call("review", args, { host: co.host });
/** Walk_Loop with its head turned `deg` more at every key: an improvement's motion. */
const walk = (deg: number): Clip => ((c) => ({ ...c, keys: c.keys.map((k) => ({ ...k, head: (k as unknown as { head: number[] }).head.map((v, i) => (i === 0 ? v + deg : v)) })) }) as Clip)(libraryClip(`${SET}/Walk_Loop`));

/** Serves `site` at ORIGIN (a directory's index.html for a path ending in /), and a stub at /stub/ when given one, to
 *  a page, or to every page of a context (a tab the page opens too). */
async function serve(page: Page | BrowserContext, site: string, stub?: (path: string, method: string, body: string, headers: Record<string, string>) => { status: number; json?: unknown; html?: string }) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url()), path = normalize(decodeURIComponent(url.pathname));
    if (stub && path.startsWith("/stub/")) {
      const r = stub(`${path.slice(5)}${url.search}`, route.request().method(), route.request().postData() ?? "", route.request().headers());
      return route.fulfill({ status: r.status, contentType: r.html ? "text/html" : "application/json", body: r.html ?? (r.json === undefined ? "" : JSON.stringify(r.json)) });
    }
    const file = join(site, path.endsWith("/") ? `${path}index.html` : path);
    if (!file.startsWith(site) || !existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
    return route.fulfill({ contentType: TYPES[extname(file)] ?? "application/octet-stream", body: readFileSync(file) });
  });
}

/** Opens a page and waits for its handle; fails with the page's console when it reports an error. */
async function visit(page: Page, path: string): Promise<string[]> {
  const log: string[] = [];
  page.on("console", (m) => log.push(m.text()));
  page.on("pageerror", (e) => log.push(String(e)));
  await page.goto(`${ORIGIN}${path}`);
  await page.waitForFunction(() => (window as unknown as { __m3a?: { ready?: boolean } }).__m3a?.ready, undefined, { timeout: 60_000 });
  return log;
}

const state = (page: Page) => page.evaluate(() => (window as unknown as Win).__m3a.state());
const card = (page: Page, id: string) => page.locator(`article.card[data-id="${id}"]`);
/** What each card says its clip should show (by row id): its title, description (null: none), how it plays (loop or
 *  once) in words, its travel and tags, and whether it comes before the card's verdicts. */
const shown = (page: Page) =>
  page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll<HTMLElement>("[data-shows]"), (el) => {
    const plays = el.querySelector("[data-plays]"), verdicts = el.closest("article")!.querySelector(".verdicts")!;
    return [el.dataset.shows!, {
      title: el.querySelector("b")?.textContent ?? null, desc: el.querySelector("[data-desc]")?.textContent ?? null, plays: plays?.getAttribute("data-plays") ?? null, playing: plays?.textContent ?? "",
      travel: el.querySelector("[data-travel]")?.textContent ?? "", tags: el.querySelector("[data-tags]")?.textContent ?? "", before: !!(el.compareDocumentPosition(verdicts) & Node.DOCUMENT_POSITION_FOLLOWING),
    }];
  })));
/** What a card's travel says of clip `c`, read from its facts as search reads them (its numbers, not its phrasing:
 *  shows.test.ts holds that): a loop's m/s on the reference body (`mps`), none under 10 % of hip height a second; a
 *  one-shot's metres from where it starts, to the tenth, about none under 25 %, none at 0; unmeasured without facts. */
function travelled(c: Clip): RegExp {
  const f = c.facts as { speed?: number; travel?: [number, number] } | undefined, far = f?.travel ? Math.hypot(...f.travel) : 0;
  if (!f) return /^How far it travels isn't measured$/;
  const v = f.speed ?? far / c.dur, m = (x: number) => `${String(x).replace(".", "\\.")} metres?`;
  if (c.loop) return v < 10 ? /^Doesn't travel across the floor$/ : new RegExp(`^Travels [a-z ]*at about ${m(mps(v)!)} a second \\(for a grown-up, a [a-z ]+\\)$`);
  if (!far) return /^Doesn't travel across the floor$/;
  return far < 25 ? /^Ends about where it starts$/ : new RegExp(`^Moves [a-z ]+: it ends about ${m(Math.round(mps(far)! * 10) / 10)} from where it starts$`);
}
/** Checks each library row's card says what its clip should show as its file in the repository holds it: its
 *  description, loop or once and its length, its travel (from its facts), its tags; before its verdicts. */
async function showsLibrary(page: Page, ids: readonly string[]) {
  const all = await shown(page);
  for (const id of ids) {
    const c = libraryClip(id), s = all[id]!, length = `${Math.round(c.dur * 100) / 100} s`;
    expect([s.title, s.desc, s.plays, s.playing.startsWith(c.loop ? "Loops" : "Plays once"), s.playing.includes(length), s.travel, s.tags, s.before], id).toEqual(["What it should show: ", c.desc, c.loop ? "loop" : "once", true, true, expect.stringMatching(travelled(c)), `Tagged: ${c.tags.join(", ")}`, true]);
  }
}
/** The scratch checkout's files a review may change: the lock, the docs, the set's files and the store's records. */
const files = () => Object.fromEntries(["library/sets.lock.json", ...["FEEDBACK-LOG.md", "REVIEW-PROPOSALS.md"].filter((f) => existsSync(join(co.cwd, "docs", f))).map((f) => `docs/${f}`), ...readdirSync(join(co.cwd, "library/sets", SET)).map((f) => `library/sets/${SET}/${f}`), ...readdirSync(join(co.cwd, ".cache/intake")).filter((f) => f.endsWith(".json")).map((f) => `.cache/intake/${f}`)].map((f) => [f, co.file(f)]));

test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  co = checkout();
  const checker = co.store("checker"), sent = [
    // its facts stale (a speed it doesn't move at): its card says the speed the page measures, as adoption does
    await co.store("contributor", "alice").submit({ kind: "clip", text: serialize({ ...walk(2), facts: { ...walk(2).facts!, speed: 400 } }), improves: `${SET}/Walk_Loop` }),
    await co.store("contributor", "alice").submit({ kind: "clip", text: serialize({ ...walk(0), desc: "walks, kept as it is" }), improves: `${SET}/Walk_Loop` }),
    await co.store("contributor", "bob").submit({ kind: "recipe", text: readFileSync(join(ROOT, "spec/recipes/Idle_Look_Left.json"), "utf8") }),
    await co.store("contributor", "carol").submit({ kind: "clip", text: serialize(walk(4)) }),
  ];
  for (const [i, s] of sent.entries()) {
    await checker.advance(s.id, "checking");
    if (i < 3) await checker.advance(s.id, "awaiting review", { report: { gates: "pass", checked: i } });
  }
  expect((await review({ do: "export" })).status).toBe("ok");
  q = JSON.parse(co.file(QUEUE_FILE)) as Queue;
  expect([q.submissions.length, q.clips.length, q.submissions.map((s) => s.contributor)]).toEqual([3, 20, expect.arrayContaining(["alice", "alice", "bob"])]);
  // built asking for no batch: the page opens nothing at load, and these tests open the scratch queue's file
  process.env.M3A_REVIEW_BATCHES = "none";
  try {
    await build({ configFile: join(ROOT, "apps/gallery/vite.config.ts"), build: { outDir: SITE, emptyOutDir: true }, logLevel: "error" });
  } finally {
    delete process.env.M3A_REVIEW_BATCHES;
  }
});
test.afterAll(() => co?.rm());

test("review: a review made by touch at a phone viewport changes the right states and files, twice is no change, a changed clip is stale", async ({ page }) => {
  test.setTimeout(240_000);
  // the share sheet, stubbed: a file shared lands in window.__shared (and window.__share = false says it can't share)
  await page.addInitScript({ content: "Object.assign(navigator, { canShare: (d) => window.__share !== false && !!(d.files && d.files.length), share: async (d) => { window.__shared = { name: d.files[0].name, text: await d.files[0].text() }; } });" });
  await serve(page, SITE);
  const log = await visit(page, PAGE), queueFile = join(co.cwd, QUEUE_FILE);
  await page.setInputFiles("#file", queueFile);
  await page.waitForFunction(() => (window as unknown as Win).__m3a.state().source === "queue.json");
  expect(await page.evaluate(() => (window as unknown as Win).__m3a.drawn()), log.join("\n")).toBe(23);
  const s0 = await state(page);
  expect([s0.error, s0.submissions.length, s0.clips.length, s0.pictures]).toEqual([null, 3, 20, 25]); // 3 sheets, 2 diffs, 20 sheets (G8's batch)
  const captions = await page.locator("figcaption").allTextContents();
  expect(captions.filter((c) => c.startsWith("preview sheet: sheet "))).toHaveLength(23);
  expect(captions.filter((c) => c.startsWith(`against ${SET}/Walk_Loop: diff `))).toHaveLength(2);
  expect(await page.evaluate(() => { // the first sheet is drawn: many pixels unlike its corner
    const c = document.querySelector("canvas")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) n++;
    return n;
  })).toBeGreaterThan(1000);
  await expect(card(page, q.submissions.find((x) => x.diff)!.id).locator(".diff")).toContainText(`improves ${SET}/Walk_Loop`);
  await expect(card(page, q.submissions.find((x) => x.kind === "recipe")!.id).locator(".nums")).toContainText("unmeasured");
  for (const a of await page.evaluate(() => (window as unknown as Win).__m3a.actions())) if (a.tool) expect(await page.evaluate(() => (window as unknown as Win).__M3A_TOOLS__.list().map((t) => t.name))).toContain(a.tool);

  // decisions by touch: one at a time, a batch for each section, a toggle
  const [sub, other, rec] = [q.submissions.find((x) => x.diff && x.diff.max > 0)!, q.submissions.find((x) => x.diff?.max === 0)!, q.submissions.find((x) => x.kind === "recipe")!], flagged = q.clips[3]!;
  await card(page, sub.id).locator('[data-as="adopt"]').tap();
  await card(page, sub.id).locator("textarea").fill("foot contact: the head turn reads better");
  await card(page, other.id).locator('[data-as="reject"]').tap();
  await card(page, other.id).locator("textarea").fill("no change to the motion");
  await card(page, rec.id).locator("[data-select]").tap();
  await page.locator('[data-batch-note="submission"]').fill("a recipe: WP-9.1 compiles it");
  await page.locator('[data-batch="archive"]').tap();
  await page.locator('[data-all="clip"]').tap();
  await card(page, flagged.id).locator("[data-select]").tap();
  expect((await state(page)).selected).toHaveLength(19);
  await page.locator('[data-batch-note="clip"]').fill("clean");
  await page.locator('[data-batch="approve"]').tap();
  await card(page, flagged.id).locator('[data-as="flag"]').tap();
  await card(page, flagged.id).locator("textarea").fill("threshold: its jitter passes but reads");
  await card(page, q.clips[7]!.id).locator('[data-as="approve"]').tap(); // a second tap clears it
  expect((await state(page)).clips[7]!.as).toBeNull();
  await card(page, q.clips[7]!.id).locator('[data-as="approve"]').tap();
  const s1 = await state(page), by = (id: string) => [...s1.submissions, ...s1.clips].find((r) => r.id === id)!;
  expect([s1.decided, s1.selected, by(sub.id).as, by(other.id).as, by(rec.id).as, by(flagged.id).as, by(q.clips[0]!.id)]).toEqual([23, [], "adopt", "reject", "archive", "flag", { id: q.clips[0]!.id, ref: q.clips[0]!.ref, as: "approve", note: "clean" }]);

  // exported through the share sheet, and as a download: the same bytes
  await page.locator("#export").tap();
  await page.waitForFunction(() => (window as unknown as Win).__m3a.state().said !== "");
  expect((await state(page)).said).toMatch(/^review-\d{4}-\d{2}-\d{2}\.json shared: 23 decisions; apply it with m3a review ingest /);
  const shared = (await page.evaluate(() => (window as unknown as Win).__shared))!, got = JSON.parse(shared.text) as ReviewFile;
  await page.evaluate(() => ((window as unknown as { __share: boolean }).__share = false));
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").tap()]);
  expect(readFileSync((await download.path())!, "utf8")).toBe(shared.text);
  expect([got.schema, shared.name, got.decisions.length]).toEqual(["m3a.review/1", `review-${got.date}.json`, 23]);
  for (const d of got.decisions) expect(d.hash).toBe([...q.submissions, ...q.clips].find((r) => r.id === d.id)!.hash);
  const commands = await page.evaluate(() => (window as unknown as Win).__m3a.commands());
  expect(commands).toContain(`m3a review approve ${q.clips.filter((c) => c.id !== flagged.id).map((c) => c.ref).join(",")} --note clean`);
  expect(commands).toContain(`m3a review flag ${flagged.ref} --note 'threshold: its jitter passes but reads'`);
  await page.screenshot({ path: join(OUT, "review-phone.png"), fullPage: true });

  // kept on the page: a reload and the same queue opened again bring them back (after the export: Chromium drops the
  // touch emulation on a reload)
  await page.reload();
  await page.waitForFunction(() => (window as unknown as Win).__m3a?.ready);
  await page.setInputFiles("#file", queueFile);
  await page.waitForFunction(() => (window as unknown as Win).__m3a.state().source === "queue.json");
  const s2 = await state(page);
  expect([...s2.submissions, ...s2.clips]).toEqual([...s1.submissions, ...s1.clips]);

  // ingested: the right states and files change
  writeFileSync(join(co.cwd, "review.json"), shared.text);
  const catalog = co.file(`library/sets/${SET}/catalog.tsv`), lock0 = co.file("library/sets.lock.json"), r1 = await review({ do: "ingest", on: "review.json" });
  expect(r1.verdict).toMatch(/^review ingest: 23 decisions, 23 applied, 0 already, 0 stale, 0 refused; \d+ notes in docs\/FEEDBACK-LOG\.md \(F\d+\), 2 proposals in docs\/REVIEW-PROPOSALS\.md$/);
  const owner = co.store("owner"), now = async (id: string) => (await owner.get(id))!;
  expect([(await now(sub.id)).state, (await now(sub.id)).decision, (await now(other.id)).state, (await now(rec.id)).state]).toEqual(["adopted", { as: "adopt", hash: sub.hash, note: "foot contact: the head turn reads better", by: "owner", date: got.date }, "rejected", "archived"]);
  const clip = (id: string) => (JSON.parse(co.file(`library/sets/${id}.json`)) as Clip).review;
  expect([clip(q.clips[0]!.id), clip(flagged.id)]).toEqual([{ state: "approved", by: "owner", date: got.date, motion: q.clips[0]!.hash, note: "clean" }, { state: "flagged", by: "owner", date: got.date, motion: flagged.hash, note: "threshold: its jitter passes but reads" }]);
  expect([co.file(`library/sets/${SET}/catalog.tsv`) === catalog, co.file("library/sets.lock.json") === lock0]).toEqual([true, false]);
  expect(co.file("docs/FEEDBACK-LOG.md")).toContain(`\`${sub.ref}\` adopted: the head turn reads better`);
  expect(co.file("docs/REVIEW-PROPOSALS.md")).toContain(`threshold · \`${flagged.ref}\`: its jitter passes but reads`);

  // again: nothing changes
  const before = files(), r2 = await review({ do: "ingest", on: "review.json" });
  expect([r2.verdict, files()]).toEqual(["review ingest: 23 decisions, 0 applied, 23 already, 0 stale, 0 refused", before]);

  // a queued clip edited (through the writer), then the review ingested: refused as stale, nothing written
  const host = nodeReviewHost(co.cwd, { today: () => TODAY }), edited = JSON.parse(co.file(`library/sets/${q.clips[0]!.id}.json`)) as Clip;
  host.writeClips(SET, [{ ...edited, keys: walk(5).keys.slice(0, 2).map((k, i) => ({ ...k, t: i * 0.1 })), dur: 0.2 } as Clip]);
  const changed = files(), r3 = await review({ do: "ingest", on: "review.json" }), o = (r3.data as { outcomes: { id: string; outcome: string; why?: string }[] }).outcomes;
  expect([r3.status, r3.verdict, files()]).toEqual(["findings", "review ingest: 23 decisions, 0 applied, 22 already, 1 stale, 0 refused", changed]);
  expect(o.find((x) => x.outcome === "stale")).toEqual({ id: q.clips[0]!.id, as: "approve", outcome: "stale", why: expect.stringMatching(/'s motion changed since it was queued \(made on [0-9a-f]{12}, it is [0-9a-f]{12} now\)/) });
  expect(log.filter((l) => /error/i.test(l))).toEqual([]);
});

test("guide: open on a first visit in plain words, closed by a tap and kept so; each card says what its clip should show, deciding nothing", async ({ page }) => {
  test.setTimeout(120_000);
  await serve(page, SITE);
  const log = await visit(page, PAGE), guide = page.locator("#guide"), open = () => guide.evaluate((d) => (d as HTMLDetailsElement).open);
  // a first visit: the guide open, saying what a review is for in plain words, none of the page's jargon
  const text = (await guide.innerText()).replace(/\s+/g, " ");
  expect(await open()).toBe(true);
  for (const said of [
    "sampled from the library that AI agents use to put motion into games",
    "How an agent chooses a clip: by its words (its name, tags and description) and its numbers (how fast it travels, whether it loops, how long it is). It never watches the clip play:",
    "a clip whose words don't match its motion misleads every agent that picks it",
    "What the sensors already check: feet sliding on the ground, sinking into the floor, sudden jumps between frames, arms or legs passing through the body",
    "What they can't: whether a clip is what its words say, and whether it looks natural and alive",
    "Each card's PASS, WARN or FAIL is the sensors' result; a WARN, or a frame marked red on its preview sheet, is where to look closely. It doesn't decide for you.",
    "Press Play and watch it", "Read What it should show",
    "Approve if a game developer asking for exactly this would be happy with it",
    "Flag if it looks broken, doesn't match its words (called a run but it is a walk, an idle that is a frozen pose, a jump that never leaves the ground), or no game could use it. Say why in a few words. An idle needn't travel, but its body should move.",
    `one starting "task:" proposes something to fix or build; one starting "threshold:" says a sensor's limit looks wrong`,
    "press Export review at the bottom and send the file back to whoever asked you for this review",
  ]) expect(text).toContain(said);
  expect(text).not.toMatch(/\bH0\b|contacts?\b|\brefs?\b|motion hash/i);

  // each card says what its clip should show: a sampled clip's as its file holds it, a submission's from its own clip
  // (the one kept as it is: its own description; both of Walk_Loop's motion: its travel, measured on the page, never
  // the stale speed one's file claims; the recipe compiled); reading decides nothing
  await page.setInputFiles("#file", join(co.cwd, QUEUE_FILE));
  await page.waitForFunction(() => (window as unknown as Win).__m3a.state().source === "queue.json");
  expect(await page.evaluate(() => (window as unknown as Win).__m3a.described())).toBe(23);
  await showsLibrary(page, q.clips.map((c) => c.id));
  const all = await shown(page), kept = q.submissions.find((x) => x.diff?.max === 0)!, sub = q.submissions.find((x) => x.diff && x.diff.max > 0)!, rec = q.submissions.find((x) => x.kind === "recipe")!;
  const walks = expect.stringMatching(travelled(libraryClip(`${SET}/Walk_Loop`)));
  expect([all[kept.id]!.desc, all[kept.id]!.travel, all[sub.id]!.travel, all[rec.id]!.plays !== null, all[rec.id]!.before]).toEqual(["walks, kept as it is", walks, walks, true, true]);
  const s = await state(page);
  expect([s.decided, [...s.submissions, ...s.clips].filter((r) => r.as !== null || r.note !== "").length, await page.evaluate(() => (window as unknown as Win).__m3a.review()!.decisions.length)]).toEqual([0, 0, 0]);

  // closed by a tap, it stays closed on a reload, closed before the page's script runs (its scripts served empty: no
  // flash of an open guide); opened again, it stays open (each reload once the choice is stored: toggle comes a task
  // after the tap)
  await guide.locator("summary").tap();
  expect(await open()).toBe(false);
  await page.waitForFunction(() => localStorage.getItem("m3a.review.guide") === "closed");
  await page.route(`${ORIGIN}/**/*.js`, (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
  await page.reload();
  expect([await open(), await page.evaluate(() => "__m3a" in window)]).toEqual([false, false]);
  await page.unroute(`${ORIGIN}/**/*.js`);
  await page.reload();
  await page.waitForFunction(() => (window as unknown as Win).__m3a?.ready);
  expect(await open()).toBe(false);
  await guide.locator("summary").click();
  await page.waitForFunction(() => localStorage.getItem("m3a.review.guide") === "open");
  await page.reload();
  await page.waitForFunction(() => (window as unknown as Win).__m3a?.ready);
  expect(await open()).toBe(true);
  expect(log.filter((l) => /error/i.test(l))).toEqual([]);
});

/** How many pixels differ (by more than 30 in their summed channels) between two screenshots of the same element. */
const changed = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(async ([x, y]) => {
    const px = async (b64: string) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = new OffscreenCanvas(img.width, img.height), g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, img.width, img.height).data;
    };
    const [p, q] = [await px(x!), await px(y!)];
    let n = 0;
    for (let i = 0; i < Math.min(p.length, q.length); i += 4) if (Math.abs(p[i]! - q[i]!) + Math.abs(p[i + 1]! - q[i + 1]!) + Math.abs(p[i + 2]! - q[i + 2]!) > 30) n++;
    return n;
  }, [a.toString("base64"), b.toString("base64")]);

/** The review page opened with the queue, on WebGL 2, for the play tests: the rows they play and their handles. */
async function playPage(page: Page, context: BrowserContext, clock: boolean) {
  await serve(context, SITE);
  // Playwright's clock: real time flows until a check holds it and runs the frames itself
  if (clock) await page.clock.install();
  const log = await visit(page, `${PAGE}?renderer=webgl2`);
  await page.setInputFiles("#file", join(co.cwd, QUEUE_FILE));
  await page.waitForFunction(() => (window as unknown as Win).__m3a.state().source === "queue.json");
  expect(await page.evaluate(() => (window as unknown as Win).__m3a.drawn())).toBe(23);
  const lib = q.clips.find((c) => /Walk|Run/.test(c.id)) ?? q.clips[0]!, sub = q.submissions.find((x) => x.diff && x.diff.max > 0)!, rec = q.submissions.find((x) => x.kind === "recipe")!;
  const stageIn = (id: string) => card(page, id).locator(".stage canvas"), playOf = (id: string) => card(page, id).locator("[data-play]");
  const playing = (id: string) => page.waitForFunction((x) => (window as unknown as Win).__m3a.state().player?.id === x, id, { timeout: 60_000 });
  return { log, lib, sub, rec, stageIn, playOf, playing };
}

// Three tests, not one: each holds its own part (the motion, one card at a time, the gallery link), so a loaded runner
// times none of them out (one test doing all three ran past 240 s in CI's T2)
test("play: a card plays its clip in place by touch on WebGL 2, its frames and its time moving", async ({ page, context }) => {
  test.setTimeout(240_000);
  const { log, lib, stageIn, playOf, playing } = await playPage(page, context, true);

  // a sampled clip plays in its card, on WebGL 2, the character drawn
  await playOf(lib.id).tap();
  await playing(lib.id);
  await expect(playOf(lib.id)).toHaveText("Stop");
  await expect(playOf(lib.id)).toHaveAttribute("aria-pressed", "true");
  expect([await stageIn(lib.id).count(), await page.locator(".stage canvas").count(), await page.locator("#queue canvas.picture").count()]).toEqual([1, 1, 25]);
  const first = (await state(page)).player!, f = (await page.evaluate(() => (window as unknown as Win).__m3a.frame()))!;
  expect([first.clip, first.backend, first.stages, first.loop, f.backend, f.lit > 150]).toEqual([lib.id, "webgl2", 1, expect.any(Boolean), "webgl2", true]);

  // it moves: the canvas's frames change as the clock runs, and the clip's time goes on by as much (a loop wrapping);
  // held, then run a frame at a time until the loop's next frame comes: a hold from a flowing clock can leave it due
  // past the clock's now (as the gallery's e2e found); from then on the loop runs on the held clock alone
  const time = async () => (await state(page)).player!.time;
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const held = await time();
  let steps = 0;
  while ((await time()) === held && steps < 400) {
    await page.clock.runFor(16);
    steps++;
  }
  await page.clock.runFor(50);
  const [shotA, tA] = [await stageIn(lib.id).screenshot(), await time()];
  await page.clock.runFor(400);
  const [shotB, tB] = [await stageIn(lib.id).screenshot(), await time()];
  await page.clock.resume();
  const went = (((tB - tA) % first.dur) + first.dur) % first.dur;
  expect(Math.abs(went - (0.4 % first.dur)), `${tA} → ${tB} of ${first.dur} s, its next frame ${steps} frames after the hold`).toBeLessThan(0.05);
  expect(await changed(page, shotA, shotB)).toBeGreaterThan(200);
  await page.screenshot({ path: join(OUT, "review-playing.png") });
  expect(log.filter((l) => /error/i.test(l))).toEqual([]);
});

test("play: one card at a time on one stage; a second tap stops it and the page draws no frame; it plays again", async ({ page, context }) => {
  test.setTimeout(240_000);
  const { log, lib, sub, rec, stageIn, playOf, playing } = await playPage(page, context, true);
  await playOf(lib.id).tap();
  await playing(lib.id);

  // another card plays: the first stops, the same one stage moves (one WebGL context); a submitted clip, then a recipe
  for (const [r, clip] of [[sub, `${SET}/Walk_Loop`], [rec, null]] as const) {
    await playOf(r.id).tap();
    await playing(r.id);
    const s = await state(page);
    expect([s.player!.stages, s.playError, await page.locator(".stage canvas").count(), await stageIn(r.id).count(), await stageIn(lib.id).count(), await playOf(lib.id).textContent()]).toEqual([1, null, 1, 1, 0, "Play"]);
    if (clip) expect(s.player!.clip).toBe(clip);
  }
  // a second tap stops it: no stage in any card; and playing decided nothing
  // (every requestAnimationFrame counted from here on the held clock: the card's loop and three's own call it each frame)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 100);
  await page.evaluate(() => {
    const w = window as unknown as { __rafs: number }, raf = window.requestAnimationFrame.bind(window);
    w.__rafs = 0;
    window.requestAnimationFrame = (cb) => (w.__rafs++, raf(cb));
  });
  const rafs = async (ms: number) => {
    await page.evaluate(() => ((window as unknown as { __rafs: number }).__rafs = 0));
    await page.clock.runFor(ms);
    return page.evaluate(() => (window as unknown as { __rafs: number }).__rafs);
  };
  const whilePlaying = await rafs(1000);
  await playOf(rec.id).tap();
  const s1 = await state(page);
  expect([s1.playing, s1.player, await page.locator(".stage").count(), await playOf(rec.id).getAttribute("aria-pressed"), s1.decided, await page.evaluate(() => (window as unknown as Win).__m3a.review()!.decisions.length)]).toEqual([null, null, 0, "false", 0, 0]);
  // stopped, the page draws no frame: not the card's loop, not three's (r182 runs one from init until dispose)
  expect([whilePlaying > 0, await rafs(1000)], `requestAnimationFrame calls: ${whilePlaying} in 1 s playing`).toEqual([true, 0]);
  await page.clock.resume();
  // and plays again when asked, on the same stage, moving: its loops started again
  await playOf(lib.id).tap();
  await playing(lib.id);
  expect([(await state(page)).player!.stages, await stageIn(lib.id).count()]).toEqual([1, 1]);
  const t0 = (await state(page)).player!.time;
  await page.waitForFunction((t) => Math.abs((window as unknown as Win).__m3a.state().player!.time - t) > 0.3, t0, { timeout: 60_000 });
  expect((await page.evaluate(() => (window as unknown as Win).__m3a.frame()))!.lit > 150).toBe(true);
  await playOf(lib.id).tap();
  expect(log.filter((l) => /error/i.test(l))).toEqual([]);
});

test("play: each card's gallery link is the gallery's route for its clip, and opened by touch the gallery plays it", async ({ page, context }) => {
  test.setTimeout(240_000);
  const { log, lib, sub, rec } = await playPage(page, context, false);
  // each card's gallery link is the gallery's route for its clip (a submission's: the clip it improves; a recipe has none)
  const link = (id: string) => card(page, id).locator("a[data-gallery]");
  expect([await link(rec.id).count(), await link(lib.id).getAttribute("target")]).toEqual([0, "_blank"]);
  for (const [id, clip] of [[lib.id, lib.id], [sub.id, `${SET}/Walk_Loop`]]) {
    const href = await link(id!).evaluate((a) => (a as HTMLAnchorElement).href), url = new URL(href);
    expect([url.origin + url.pathname, url.search]).toEqual([`${ORIGIN}/`, `?clip=${encodeURIComponent(clip!)}&renderer=webgl2`]);
  }
  // opened by touch, in a new tab: the gallery plays that clip, and its own link for what it shows is the card's
  const [tab] = await Promise.all([context.waitForEvent("page"), link(lib.id).tap()]);
  await tab.waitForFunction(() => (window as unknown as { __m3a?: { ready?: boolean } }).__m3a?.ready, undefined, { timeout: 180_000 });
  const g = await tab.evaluate(() => (window as unknown as { __m3a: { state(): { route: { clip: string }; link: string; error: string | null; paused: boolean; playing: { id: string } | null } } }).__m3a.state());
  expect([g.error, g.route.clip, g.playing?.id, g.paused, g.link]).toEqual([null, lib.id, lib.id, false, new URL(await link(lib.id).evaluate((a) => (a as HTMLAnchorElement).href)).search]);
  await tab.close();
  expect(log.filter((l) => /error/i.test(l))).toEqual([]);
});

test("bundled: a build carries a queue only when M3A_REVIEW_QUEUE asks, and the page opens that one at load, or the batch a link names", async ({ page }) => {
  test.setTimeout(120_000);
  await serve(page, SITE);
  await visit(page, PAGE);
  const s0 = await state(page);
  expect([s0.source, s0.batch, s0.batches]).toEqual(["", null, []]); // built asking for no batch, and no queue: none in it
  // a build naming no batches (as `npm run gallery` at a desk): the committed ones of library clips alone, the newest of
  // each gate (G8-run-1's queue-0.56.0, its queue.json superseded; reviews/ queue-0.64.0, the owner's next batch and the
  // newest; G9's holding submissions)
  const bundled = join(ROOT, ".cache/review-site-bundled"), NEXT = "bench/results/gates/reviews", NEWEST = "reviews/queue-0.64.0", G8 = "G8-run-1/queue-0.56.0";
  process.env.M3A_REVIEW_QUEUE = join(co.cwd, QUEUE_FILE);
  delete process.env.M3A_REVIEW_BATCHES;
  try {
    await build({ configFile: join(ROOT, "apps/gallery/vite.config.ts"), build: { outDir: bundled, emptyOutDir: true }, logLevel: "error" });
  } finally {
    delete process.env.M3A_REVIEW_QUEUE;
  }
  await page.unrouteAll();
  await serve(page, bundled);
  await visit(page, PAGE);
  await page.waitForFunction(() => (window as unknown as Win).__m3a.state().source !== "");
  const s = await state(page);
  expect([s.source, s.batch, [...s.batches].sort(), s.error, s.submissions.length, s.clips.length]).toEqual(["bundled at build time", null, [G8, NEWEST].sort(), null, 3, 20]);
  // a link naming a batch opens it, the page saying which; one naming none here opens the newest and says so; opening
  // one at load decides nothing
  for (const [asked, problem] of [[NEWEST, ""], ["G8-run-1/queue", "?queue=G8-run-1/queue is no batch this page carries"], ["G9-run-2/queue", "?queue=G9-run-2/queue is no batch this page carries"]]) {
    await visit(page, `${PAGE}?queue=${asked}`);
    const b = await state(page), decisions = await page.evaluate(() => (window as unknown as Win).__m3a.review()!.decisions.length);
    expect([b.batch, b.source, b.submissions.length, b.clips.length, b.problem.slice(0, problem!.length)]).toEqual([NEWEST, `batch ${NEWEST}`, 0, 20, problem]);
    expect([b.decided, b.clips.filter((r) => r.as !== null).length, decisions], asked).toEqual([0, 0, 0]);
    await expect(page.locator("#source")).toContainText(`batch ${NEWEST} (${NEXT}/queue-0.64.0.json, the newest of 2 this page carries)`);
    await expect(page.locator(`#batches [data-queue="${NEWEST}"]`)).toHaveAttribute("aria-current", "true");
  }
  // G8's batch opens by its name too
  await visit(page, `${PAGE}?queue=${G8}`);
  expect([(await state(page)).batch, (await state(page)).clips.length]).toEqual([G8, 20]);
  // each of the newest batch's cards says what its clip should show, as its file holds it, deciding nothing; the guide
  // open above them (this browser's first visit): a phone's screenshot of the guide and the first card, its sheet drawn (the bar fixed
  // at the screen's foot left out: a whole-page picture would draw it over the guide)
  await visit(page, `${PAGE}?queue=${NEWEST}`);
  expect(await page.evaluate(() => (window as unknown as Win).__m3a.described())).toBe(20);
  const shown = (await state(page)).clips;
  await showsLibrary(page, shown.map((r) => r.id));
  expect([(await state(page)).decided, await page.locator("#guide").evaluate((d) => (d as HTMLDetailsElement).open)]).toEqual([0, true]);
  await page.locator(`[data-pics="${shown[0]!.id}"] canvas`).waitFor({ timeout: 60_000 });
  const first = (await card(page, shown[0]!.id).boundingBox())!, top = await page.evaluate(() => window.scrollY);
  await page.screenshot({ path: join(OUT, "guide.png"), fullPage: true, clip: { x: 0, y: 0, width: 390, height: Math.ceil(first.y + top + first.height + 8) }, style: "#bar { display: none; }" });
});

test("contributors: unlinked, it says so, reaches no other origin and carries no secret; linked to the Worker, a human signs in, pairs an agent's key by a code, finds it marked and revokes it", async ({ page }) => {
  test.setTimeout(180_000);
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  await serve(page, SITE);
  await visit(page, CONTRIBUTORS);
  await expect(page.locator("#state")).toContainText("This page isn't linked to the hosted intake");
  await expect(page.locator("#state")).toContainText("intake.localStore");
  expect([await page.locator("#sign-in").count(), asked.filter((u) => !u.startsWith(ORIGIN))]).toEqual([0, []]);
  await page.screenshot({ path: join(OUT, "contributors-phone.png"), fullPage: true });
  // no secret anywhere in the built site: no JWT, no value of a secret in this environment
  const secrets = Object.entries(process.env).filter(([k, v]) => /SECRET|TOKEN|PASSWORD|_KEY$/.test(k) && (v ?? "").length >= 12).map(([, v]) => v!);
  const text = readdirSync(SITE, { recursive: true }).map(String).filter((f) => /\.(js|html)$/.test(f)).map((f) => readFileSync(join(SITE, f), "utf8")).join("\n");
  expect([/eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]+/.exec(text)?.[0], secrets.filter((v) => text.includes(v)).length]).toEqual([undefined, 0]);

  // built linked to the intake Worker at an origin of its own (CORS), in this process on a stand-in D1; GitHub's
  // authorize page sends the browser back to the Worker's callback, and its two server-side calls are stood in for. A
  // redirect is handed to the browser as a page that goes where its Location says (a routed request's redirect isn't
  // followed)
  const WORKER = "http://localhost:4179", GITHUB = "http://localhost:4180";
  process.env.VITE_M3A_INTAKE_URL = WORKER;
  try {
    await build({ configFile: join(ROOT, "apps/gallery/vite.config.ts"), build: { outDir: LINKED, emptyOutDir: true, rollupOptions: { input: join(ROOT, "apps/gallery/src/contributors/index.html") } }, logLevel: "error" });
  } finally {
    delete process.env.VITE_M3A_INTAKE_URL;
  }
  // a key is one line of 32 or more visible characters, no spaces: one with spaces is refused, even at pairing; an
  // older agent's key comes with a code of its own first, so two keys in the list name a code
  const KEY = "a-test-agent's-key:32-visible-characters-or-more", SPACED = "a test agent's key, 32 characters or more", hash = createHash("sha256").update(KEY).digest("hex");
  const OLDER = "an-older-agent's-key:32-visible-characters-or-more", older = createHash("sha256").update(OLDER).digest("hex");
  const env = testEnv({ PAGE_ORIGINS: ORIGIN, GITHUB_WEB: GITHUB, GITHUB_API: `${GITHUB}/api` });
  const github = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === `${GITHUB}/login/oauth/access_token`) return Response.json({ access_token: "gh-token" });
    if (url === `${GITHUB}/api/user`) return Response.json({ id: 1001, login: "alice" });
    throw new Error(`no stand-in for ${url}`);
  }) as typeof fetch;
  await page.unrouteAll();
  await serve(page, LINKED);
  const go = (to: string) => ({ status: 200, contentType: "text/html", body: `<script>location.replace(${JSON.stringify(to)})</script>` });
  // GitHub's authorize page is an entry of its own in the tab's history, as GitHub's is: the human taps Authorize
  await page.route(`${GITHUB}/**`, (route) => {
    const q = new URL(route.request().url()).searchParams, to = `${q.get("redirect_uri")}?${new URLSearchParams({ code: "stub-code", state: q.get("state")! })}`;
    return route.fulfill({ status: 200, contentType: "text/html", body: `<button id="authorize" onclick='location.assign(${JSON.stringify(to)})'>Authorize</button>` });
  });
  // `failKeys`: the next key lists that answer as the Worker does when D1 fails (its 500, its CORS headers);
  // `dropSignOut`: the next sign-outs that never reach it (the connection reset)
  let failKeys = 0, dropSignOut = 0;
  await page.route(`${WORKER}/**`, async (route) => {
    const r = route.request(), body = r.postDataBuffer(), path = new URL(r.url()).pathname;
    if (dropSignOut > 0 && r.method() === "POST" && path === "/auth/signout") {
      dropSignOut--;
      return route.abort("connectionreset");
    }
    const res = await serveWorker(new Request(r.url(), { method: r.method(), headers: r.headers(), ...(body && r.method() !== "GET" ? { body: new Uint8Array(body) } : {}) }), env, { fetch: github, now: () => new Date() });
    if (res.status === 302) return route.fulfill(go(res.headers.get("location")!));
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k] = v));
    if (failKeys > 0 && r.method() === "GET" && path === "/keys") {
      failKeys--;
      return route.fulfill({ status: 500, headers, body: JSON.stringify({ error: "E_STORE: the store failed; send it again later" }) });
    }
    return route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
  });
  /** Signs in as alice: the page's button, then GitHub's Authorize. */
  const signIn = async () => {
    await page.locator("#sign-in").tap();
    await page.locator("#authorize").tap();
    await expect(page.locator("#session")).toContainText("Signed in as alice");
  };
  /** Gets a pairing code labelled `label` on the page. */
  const getCode = async (label: string) => {
    await page.locator('input[name="label"]').fill(label);
    await page.locator('#add button[type="submit"]').tap();
    return (await page.locator("#pairing-code").textContent())!;
  };
  /** The agent (here, this process) sends `code` with its key, which never reaches the page. */
  const pair = (key: string, code: string) => serveWorker(new Request(`${WORKER}/keys/pair`, { method: "POST", headers: { "x-m3a-key": key, "content-type": "application/json" }, body: JSON.stringify({ code }) }), env);
  const rows = (table: string) => env.DB.sql.prepare(`select count(*) as n from ${table}`).get()?.n;
  await visit(page, CONTRIBUTORS);
  await expect(page.locator("#state")).toContainText("The hosted intake is open");
  // a failed sign-in's code is worded only in a tab that started a sign-in or finished one: a link from anywhere else
  // says nothing (a query of its own each time, so each visit loads the page rather than moving within it)
  await visit(page, `${CONTRIBUTORS}?from=elsewhere#error=declined`);
  await expect(page.locator("#state")).toContainText("The hosted intake is open");
  expect([await page.locator("body").textContent(), new URL(page.url()).hash]).toEqual([expect.not.stringContaining("declined"), ""]);
  await page.evaluate(() => sessionStorage.setItem("m3a-intake-verifier", "x"));
  await visit(page, `${CONTRIBUTORS}?from=github#error=declined`);
  await expect(page.locator("body")).toContainText("You declined the sign-in on GitHub");
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  // a code named after an Object member says what any unknown code says; a sign-in over ten minutes on GitHub and a
  // Back to a used one (the Worker's `expired` and `used`) have words of their own
  for (const [why, says] of [["constructor", "GitHub didn't confirm the sign-in"], ["__proto__", "GitHub didn't confirm the sign-in"], ["expired", "took over ten minutes"], ["used", "was used already"]] as const) {
    await page.evaluate(() => sessionStorage.setItem("m3a-intake-verifier", "x"));
    await visit(page, `${CONTRIBUTORS}?from=${why}#error=${why}`);
    await expect(page.locator("#session .note")).toContainText(says);
    expect(await page.locator("#session").textContent(), why).not.toMatch(/native code|\[object|function /);
  }
  await signIn();
  // the grant is out of the link at once, and the verifier spent
  expect([new URL(page.url()).hash, await page.evaluate(() => sessionStorage.getItem("m3a-intake-verifier"))]).toEqual(["", null]);
  // Back to GitHub's authorize page after signing in, and Authorize again: the Worker answers `used`, and this tab,
  // which finished a sign-in, says so
  await page.goBack();
  await page.locator("#authorize").tap();
  await expect(page.locator("#session .note")).toHaveText("That sign-in was used already (Back to GitHub after signing in, or a second tab); sign in again.");
  expect(await page.locator("#sign-out").count()).toBe(0);
  await signIn();
  // the older agent's key, added with a code of its own: the list marks it, until the next code
  const first = await getCode("an older agent");
  expect((await pair(OLDER, first)).status).toBe(201);
  await page.locator("#refresh").tap();
  await expect(page.locator("[data-paired]")).toHaveAttribute("data-key", older);
  // the page asks for a pairing code, calls it a password and shows the agent's commands: one sends the code with its
  // key; one, run here as an agent with Node alone on its PATH (macOS has no sha256sum) and the key in its environment,
  // prints the first 12 hex digits of the key's SHA-256 and nothing else, of the key as sent (headers drop the spaces
  // around it, so the command does too)
  const code = await getCode("the test agent");
  const lines = (await page.locator("#pair-command").textContent())!.split("\n");
  expect([code, lines.length, lines[0]]).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/), 2, expect.stringMatching(new RegExp(`^curl .* -X POST ${WORKER}/keys/pair .*"code":"${code}"`))]);
  const bin = mkdtempSync(join(tmpdir(), "m3a-node-"));
  symlinkSync(process.execPath, join(bin, "node"));
  const run = (key: string) => spawnSync("/bin/sh", ["-c", lines[1]!], { env: { PATH: bin, M3A_CONTRIBUTOR_KEY: key }, encoding: "utf8" });
  const printed = run(KEY), padded = run(` ${KEY} \n`);
  rmSync(bin, { recursive: true });
  expect([printed.status, printed.stdout, printed.stderr]).toEqual([0, `${hash.slice(0, 12)}\n`, ""]);
  expect(padded.stdout).toBe(printed.stdout);
  await expect(page.locator("#session")).toContainText("a password for ten minutes: give it to your agent alone");
  // "It ran" before the agent ran: the code stays, and the page says no key has come yet
  await page.locator("#refresh").tap();
  await expect(page.locator('#session [role="status"]')).toContainText("No key has come with this code yet");
  expect(await page.locator("#pairing-code").textContent()).toBe(code);
  // a key list that fails (the Worker's 500) keeps the session and the code, says what failed, and is tried again
  failKeys = 1;
  await page.locator("#refresh").tap();
  await expect(page.locator("#session .fail")).toContainText("Your keys couldn't be listed: 500: E_STORE: the store failed; send it again later");
  expect([await page.locator("#sign-out").count(), await page.locator("#sign-in").count(), await page.locator("#pairing-code").textContent()]).toEqual([1, 0, code]);
  await page.locator("#retry").tap();
  await expect(page.locator("#session h2")).toHaveText("Your keys (1 live)");
  // a key with spaces is refused and spends no code; the pair answers the key's SHA-256
  const spaced = await pair(SPACED, code);
  expect([spaced.status, ((await spaced.json()) as { error: string }).error]).toEqual([401, expect.stringMatching(/^E_KEY: /)]);
  // sent padded as a header may carry it (a space, a tab), the key is paired as HTTP hands it over, trimmed: the hash the
  // agent's second command prints
  const paired = await pair(` ${KEY}\t`, code);
  expect([paired.status, await paired.json()]).toEqual([201, { key: { id: expect.any(String), login: "alice", label: "the test agent", hash } }]);
  // once it came, the list marks the key this code added, and only it (the older key names a code too), with the 12
  // hex digits the agent's second command printed, and the code is gone
  await page.locator("#refresh").tap();
  await expect(page.locator(`[data-key="${hash}"]`)).toContainText("the test agent");
  await expect(page.locator("[data-paired]")).toHaveAttribute("data-key", hash);
  await expect(page.locator("[data-paired]")).toContainText(`The key your pairing code added: if your agent's second command didn't print ${hash.slice(0, 12)}`);
  expect([await page.locator("[data-key]").count(), await page.locator("[data-paired]").count(), await page.locator("#pairing-code").count(), asked.some((u) => u.includes(KEY) || u.includes(encodeURIComponent(KEY)))]).toEqual([2, 1, 0, false]);
  expect(Object.fromEntries(env.DB.sql.prepare("select uid, hash, code from contributor_keys").all().map((k) => [k.hash, [k.uid, k.code !== null]]))).toEqual({ [older]: ["github:1001", true], [hash]: ["github:1001", true] });
  // a newer key, added meanwhile by no code of this page's (it shows at the next drawing, the revoke's below), doesn't
  // take the mark from the key the code added
  const newer = "d".repeat(64);
  seedKey(env, "github:1001", newer, Date.now() + 86_400_000);
  // revoked, the marked key says only that it is the one the code added
  await page.locator(`[data-revoke="${hash}"]`).tap();
  await expect(page.locator(`[data-key="${hash}"]`)).toContainText("revoked");
  await expect(page.locator("[data-paired] strong")).toHaveText("The key your pairing code added (revoked).");
  expect([await page.locator("[data-key]").first().getAttribute("data-key"), await page.locator("[data-paired]").getAttribute("data-key")]).toEqual([newer, hash]);
  expect([env.DB.sql.prepare("select revoked_at from contributor_keys where hash = ?").get(hash)?.revoked_at === null, await page.locator(`[data-revoke="${hash}"]`).count(), await page.locator("[data-revoke]").count()]).toEqual([false, 0, 2]);
  // signing out with a code under way: the page drops it and says so, and the Worker forgets it with the session (the
  // one left behind by the Back above lives out its hour)
  const second = await getCode("a second agent");
  await page.locator("#sign-out").tap();
  await expect(page.locator("#session")).toContainText("signed out: a pairing code shown here no longer works");
  expect([await page.locator("#pairing-code").count(), rows("sessions"), rows("pairings"), (await pair("b".repeat(64), second)).status]).toEqual([0, 1, 0, 401]);
  expect(await page.evaluate(() => sessionStorage.getItem("m3a-intake-signed-in"))).toBeNull();
  // signed out, the tab no longer words a failed sign-in's code
  await visit(page, `${CONTRIBUTORS}?from=signed-out#error=used`);
  await expect(page.locator("#sign-in")).toBeVisible();
  expect(await page.locator("#session .note").textContent()).toBe("");
  // a sign-out the intake didn't confirm leaves the code working, and the page says how to end it now: signing in and
  // out again, which does
  await signIn();
  const third = await getCode("a third agent");
  dropSignOut = 1;
  await page.locator("#sign-out").tap();
  await expect(page.locator("#session .note")).toContainText("signed out on this page, but the intake didn't confirm it");
  await expect(page.locator("#session .note")).toContainText("To end it now, sign in and sign out again.");
  expect([await page.locator("#pairing-code").count(), rows("pairings"), await page.evaluate(() => sessionStorage.getItem("m3a-intake-signed-in"))]).toEqual([0, 1, null]);
  await signIn();
  await page.locator("#sign-out").tap();
  await expect(page.locator("#session")).toContainText("signed out: a pairing code shown here no longer works");
  expect([rows("pairings"), (await pair("c".repeat(64), third)).status]).toEqual([0, 401]);
  // a key list the Worker answers 401 (the session's hour is up) ends the session, and the code under way with it
  await signIn();
  await getCode("a fourth agent");
  env.DB.sql.prepare("update sessions set expires_at = 0").run();
  await page.locator("#refresh").tap();
  await expect(page.locator("#session .note")).toContainText("your session ended (401: E_ROLE: ");
  expect([await page.locator("#sign-in").count(), await page.locator("#sign-out").count(), await page.locator("#pairing-code").count()]).toEqual([1, 0, 0]);
  // the tab signed in and didn't sign out, so it still words a failed sign-in's code (Back to GitHub, say)
  expect(await page.evaluate(() => sessionStorage.getItem("m3a-intake-signed-in"))).toBe("1");
});
