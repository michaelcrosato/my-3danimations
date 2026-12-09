// Compose and wire (PLAN.md WP-7.2b): recipe.compile, graph.validate and graph.sim on every surface; then each one's
// failing input with its code and fix. A recipe: a misspelt operation or clip (R-E002, R-E008 with did you mean, no
// file written), a missing file (E_PATH), one too long to build (E_ARGS, at once), a clip of a tier the game hasn't
// opted in to (E_TIER through the library's resolver, naming the game.json line) and, opted in, the credit it owes. A
// graph: a recipe of more than 64 steps or more than 100,000 step samples (the verifier's ten smooths on 600 s at 120
// fps), or reading more than 100,000,000 list points at its samples (a pin's path just past it on 400 s at 120 fps, as
// the verifier's of 600,000 points; a weight curve, a sequence's items, two pins together), or making a clip of more
// than 3,600 samples for its key fit (the verifier's walk sequenced to 598.5 s, at 30 and at 120 fps; naming the step
// that last changed the length, or the clip), each before compiling, while every recipe the repository ships passes,
// and a clip of 3,600 samples (120 s at 30 fps, 30 s at 120) is taken. A graph: a misspelt clip and state (G-E009
// with did you mean, G-E003), a cc-by clip (the game.json line), a recipe state (the file to pass), which checks once
// its compiled file is given, named in hints as given (a path) or as `<the clip's JSON>`; a WORKSHOP copy found, a
// missing one the copy to make; 64 clips taken, 65 refused. A script:
// the example trace matched byte for byte, a strike with no hit event alone making findings, the sensors' findings
// whole (five and the call listing them all, or all of them with verbose, past simulate's old 12), a hit window from
// a clip's own event on a character file, a trace that differs with hints that run it again as given (a script,
// character and clip file whose names the shell would split passed as given), an unknown trigger (S-E003, not run), an
// unknown character (E_ARGS), a character file's absolute path never echoed (a run's hint names it and its script by
// placeholders), nor a script's that is no JSON (E_JSON), a run too costly refused, by what its graph and script hold
// at once (its steps; 501 layers on 60 s; a blend of 1,000 points, and a 2D one of 64 on 60 s, while a 1D one of 64
// passes a minute and one of 5 with an upper layer the longest script; 20,000 transitions, one of 10,000 conditions,
// and one from 10,000 states, each on 60 s; 1,001 parameters on 60 s, and 1,000 with a number eased in) and, after a
// run without poses, by what its fades play out (a state left for another every step) and by a held clip played at
// several times at once (Idle_Loop retimed to 15 s in two states left for each other every step, fades cut, on 20 s;
// in two layers that plant it, on 60 s; not over the upper body alone; over 10 uncut fades but not 30),
// while the shipped graphs pass at the longest script, Locomotion through its run without poses with 120 transitions; a
// character whose bones' names miss a required bone refused (E_RIG), then run with the patch its retarget.inspect call
// gives (mapping), the run's hints keeping it; a generated character (gen-<seed>, D119) run with no file; and writes
// only under check-output/recipe.compile/ and check-output/graph.sim/.
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { openLibrary } from "@m3a/library/node";
import { join } from "node:path";
import { bind, graph as G, playable, recipe, type AnimClip } from "@m3a/core";
import { describe, expect, it } from "vitest";
import { nodeHost } from "../src/node.ts";
import { Registry, type Reply } from "../src/registry/index.ts";
import { bounded, MAX_FIT_SAMPLES, MAX_LIST_READS, MAX_RECIPE_STEPS, MAX_STEP_SAMPLES } from "../src/tools/clips.ts";
import { simulate, type SimScript } from "../src/sim/index.ts";
import { TINY } from "../src/tools/body.ts";
import { faded, runCost } from "../src/tools/compose.ts";
import { boundHolds, type Reread } from "../src/tools/judge.ts";
import { COMPOSE, RETARGET } from "../src/tools/index.ts";
import { exampleCwd, hintedCalls, ROOT, runExamples } from "./helpers/surfaces.ts";

type Row = Record<string, unknown>;
const L = "spec/graphs/Locomotion.json", Q = "QUATERNIUS_3D2DGE/", text = (f: string) => readFileSync(join(ROOT, f), "utf8");
/** Locomotion as JSON to change, and a short script: a jab thrown at 0.1 s, no filmstrip. */
const loco = () => JSON.parse(text(L)) as { states: Record<string, Row>; transitions: Row[]; layers: { states: Record<string, Row> }[] };
const SHORT = JSON.stringify({ format: "2.0", id: "SIMS/Short", dur: 0.6, film: 0, input: [{ t: 0.1, trigger: "punch" }] });

/** Runs `body` with the compose tools called in one fresh seeded working directory (game.json's tiers when given). */
async function inCwd(body: (call: (tool: string, args: object) => Promise<Reply<Row>>, cwd: string) => Promise<void>, tiers?: string[]): Promise<void> {
  const { cwd, rm } = exampleCwd(), reg = new Registry(COMPOSE), host = nodeHost(cwd);
  try {
    if (tiers) writeFileSync(join(cwd, "game.json"), JSON.stringify({ tiers }));
    await body((tool, args) => reg.call(tool, args, { host, form: "cli" }) as Promise<Reply<Row>>, cwd);
  } finally {
    rm();
  }
}
/** Each issue a reply gives: its code, where and fix. */
const issues = (r: Reply<Row>) => (r.data!.issues as Row[]).map((i) => `${i.code} ${i.step ?? ""}${i.field}: ${i.fix}`);

describe("compose and wire", () => {
  runExamples(COMPOSE);

  it("recipe.compile: a clip file with its facts; a misspelt op or clip as findings, no file; a missing file; one too long refused at once; a clip out of the game's tiers refused, and opted in, its credit owed", () =>
    inCwd(async (call, cwd) => {
      const jab = await call("recipe.compile", { recipe: "spec/recipes/Jab_Left.json" }), file = readFileSync(join(cwd, "check-output/recipe.compile/Jab_Left.clip.json"), "utf8");
      expect(jab.data).toMatchObject({ id: "RECIPES/Jab_Left", line: "RECIPES/Jab_Left: MESH2MOTION/Fighting_Right_Jab; jab mirrored", keys: 12, fit: [1, 23], license: "CC0-1.0", sources: ["MESH2MOTION/Fighting_Right_Jab"], sha256: recipe.sha256(file), metrics: { verdict: "pass" } });
      expect(JSON.parse(file).facts).toMatchObject({ by: "m3a-facts@1", strike: [expect.any(Number)] }); // the strike graph.sim looks for a hit at
      const bad = (steps: object[]) => call("recipe.compile", { recipe: JSON.stringify({ format: "2.0", id: "RECIPES/Bad", steps }) });
      const op = await bad([{ op: "clip", id: "MESH2MOTION/Fighting_Right_Jab" }, { op: "mirorr", in: "s1" }]);
      expect([op.status, op.data!.path, issues(op), op.next]).toEqual(["findings", null, ['R-E002 2op: did you mean "mirror"?'], "fix each issue as its fix says, then `recipe.compile <the recipe's JSON>` again"]);
      expect((await bad([{ op: "clip", id: "MESH2MOTION/Fighting_Right_Jabb" }])).lines).toEqual(["R-E008 step 1 id: no clip MESH2MOTION/Fighting_Right_Jabb in the library; fix: did you mean MESH2MOTION/Fighting_Right_Jab?"]);
      expect(readdirSync(join(cwd, "check-output/recipe.compile"))).toEqual(["Jab_Left.clip.json"]);
      // slow retimes in a row, or a long sequence, refused before compile builds them (each step's length bounded)
      const slow = [1, 2, 3].map((k) => ({ op: "retime", in: `s${k}`, speed: 0.05 })), long = [{ op: "retime", in: "s1", dur: 300 }, { op: "sequence", items: ["s2", "s2", "s2"] }];
      for (const [steps, at] of [[slow, "step 4: retime makes the clip 7336 s long"], [long, "step 3: sequence makes the clip 900 s long"]] as const) {
        const r = await bad([{ op: "clip", id: "MESH2MOTION/Fighting_Right_Jab" }, ...steps]);
        expect([r.status, r.error!.code, r.error!.message.split(",")[0]]).toEqual(["usage", "E_ARGS", `${at}`]);
      }
      // its cost bounded at once: more than 64 steps, or more than 100,000 samples built (each step's length times its fps)
      const smooths = (k: number, window = 5) => Array.from({ length: k }, (_, i) => ({ op: "smooth", in: `s${i + 2}`, window })), stride = [{ op: "clip", id: `${Q}Walk_Loop` }];
      const verifier = await call("recipe.compile", { recipe: JSON.stringify({ format: "2.0", id: "RECIPES/Many", fps: 120, steps: [...stride, { op: "retime", in: "s1", dur: 600 }, ...smooths(10)] }) });
      expect([verifier.status, verifier.error]).toEqual(["usage", { code: "E_ARGS", message: "the recipe's 12 steps build 792160 samples in all (each step's length times 120 fps), past the 100000 one call compiles; use fewer steps, or a lower fps" }]);
      expect((await bad([...stride, { op: "retime", in: "s1", dur: 2 }, ...smooths(63, 0.1)])).error).toEqual({ code: "E_ARGS", message: `the recipe has 65 steps, past the ${MAX_RECIPE_STEPS} one call compiles; use fewer steps` });
      // and the list points its steps read at each sample (a pin's path, a blend's weight curve, a sequence's items): a
      // pin's path of 2,084 points on 400 s at 120 fps, just past the bound, refused before compiling, as the verifier's
      // of 600,000 points is (128 s unbounded); a curve, a sequence, and two pins each under the bound but past it
      // together (the step reading most named)
      const reads = (step: string, n: number, read: number, fix: string, all = "") => ({ code: "E_ARGS", message: `${step} at each of its ${n} samples, ${read} list points${all}, past the ${MAX_LIST_READS} one call compiles; use ${fix}, or a lower fps` });
      const pin = (n: number, dur: number, at = "s2") => ({ op: "pin", in: at, end: "handL", path: Array.from({ length: n }, (_, i) => [(i * dur) / n, 300, 200, 900]) });
      const far = await call("recipe.compile", { recipe: JSON.stringify({ format: "2.0", id: "RECIPES/Pin", fps: 120, steps: [...stride, { op: "retime", in: "s1", dur: 400 }, pin(2_084, 400)] }) });
      expect([far.status, far.error]).toEqual(["usage", reads("step 3: pin reads its 2084-point path", 48_000, 100_032_000, "fewer path points")]);
      const punch = { op: "clip", id: "MESH2MOTION/Fighting_Right_Jab" }, minutes = (k: number) => ({ op: "retime", in: `s${k}`, dur: 100 }), curve = Array.from({ length: 100_000 }, (_, i) => [i / 1000, 0.5]);
      expect((await bad([...stride, minutes(1), punch, minutes(3), { op: "blend", a: "s2", b: "s4", warp: false, w: curve }])).error).toEqual(reads("step 5: blend reads its 100000-point weight curve", 3000, 300_000_000, "fewer curve points"));
      expect((await bad([{ ...punch, from: 0, to: 1 / 64 }, { op: "sequence", items: Array.from({ length: 19_200 }, () => "s1"), fade: 0 }])).error).toEqual(reads("step 2: sequence reads its 19200 items", 9000, 172_800_000, "fewer, longer items"));
      expect((await bad([...stride, minutes(1), pin(20_000, 100), pin(20_000, 100, "s3")])).error).toEqual(reads("step 3: pin reads its 20000-point path", 3000, 60_000_000, "fewer path points", "; the recipe's steps read 120000000 in all"));
      // every recipe the repository ships passes, far under the bounds; a clip of exactly MAX_FIT_SAMPLES passes, at 30
      // fps (120 s) and at 120 (30 s), and one a sample longer is refused (checked first, so a bound gone fails here,
      // before the long sequences below would compile)
      const lib = openLibrary({ tiers: ["cc0", "cc-by", "cmu"] }), shipped = [...readdirSync(join(ROOT, "spec/recipes")).map((f) => `spec/recipes/${f}`), "bench/starters/B5/emote.json", "bench/starters/B6/punch.json"];
      for (const f of shipped) expect(() => bounded(JSON.parse(text(f)) as recipe.Recipe, (id) => lib.clip(id).clip), f).not.toThrow();
      const slowly = (fps: number, dur: number) => () => bounded({ format: "2.0", id: "RECIPES/Slow", fps, steps: [{ op: "clip", id: `${Q}Walk_Loop` }, { op: "retime", in: "s1", dur }] }, (id) => lib.clip(id).clip);
      for (const [fps, dur] of [[30, 120], [120, 30]] as const) {
        expect(slowly(fps, dur), `${dur} s at ${fps}`).not.toThrow();
        expect(slowly(fps, dur + 1 / fps), `${dur} s and a sample at ${fps}`).toThrow(`step 2: retime makes the clip ${dur} s long, ${MAX_FIT_SAMPLES + 1} samples at ${fps} fps, past the ${MAX_FIT_SAMPLES} one call fits keys to`);
      }
      // the refusal names the step that last changed the length, not a later one that keeps it (a mirror, a blend of
      // the longer input), and "the clip" when a clip step's own span is the cause (a 300 s clip, mirrored)
      const walkOf = (dur?: number) => (id: string) => ({ ...lib.clip(id).clip, ...(dur ? { dur } : {}) });
      const fitOf = (steps: object[], dur?: number) => () => bounded({ format: "2.0", id: "RECIPES/Long", steps: [{ op: "clip", id: `${Q}Walk_Loop` }, ...steps] } as recipe.Recipe, walkOf(dur));
      const past = "past the 3600 one call fits keys to (120 s at 30 fps); make it shorter (a graph plays parts in turn), or at a lower fps";
      expect(fitOf([{ op: "sequence", items: Array.from({ length: 100 }, () => "s1"), fade: 0 }, { op: "mirror", in: "s2" }, { op: "blend", a: "s1", b: "s3" }])).toThrow(`step 2: sequence makes the clip 133.3 s long, 3999 samples at 30 fps, ${past}`);
      expect(fitOf([{ op: "mirror", in: "s1" }], 300)).toThrow(`the clip is 300 s long, 9000 samples at 30 fps, ${past}`);
      // and the samples its clip's keys are fitted to (its last step's length times its fps), which cost about their
      // square: the verifier's walk sequenced 449 times (598.5 s: past 13 CPU-minutes at 30 fps unbounded, about 3.4 h at
      // 120), refused at once at either rate, naming the step that makes it
      const fitting = (n: number, fps: number) => ({ code: "E_ARGS", message: `step 2: sequence makes the clip 598.5 s long, ${n} samples at ${fps} fps, past the ${MAX_FIT_SAMPLES} one call fits keys to (${MAX_FIT_SAMPLES / fps} s at ${fps} fps); make it shorter (a graph plays parts in turn), or at a lower fps` });
      for (const [fps, n] of [[30, 17_956], [120, 71_823]] as const) {
        const walks = await call("recipe.compile", { recipe: JSON.stringify({ format: "2.0", id: "RECIPES/Walks", fps, steps: [...stride, { op: "sequence", items: Array.from({ length: 449 }, () => "s1"), fade: 0 }] }) });
        expect([walks.status, walks.error]).toEqual(["usage", fitting(n, fps)]);
      }
      expect([MAX_STEP_SAMPLES, MAX_LIST_READS, MAX_FIT_SAMPLES]).toEqual([100_000, 100_000_000, 3_600]);
      expect((await call("recipe.compile", { recipe: "spec/recipes/Nope.json" })).error).toEqual({ code: "E_PATH", message: "can't read spec/recipes/Nope.json (ENOENT); paths are relative to the working directory" });
      // a library clip of a tier the game hasn't opted in to is refused naming the opt-in, not compile's "no clip" (L3)
      const walk = { recipe: "spec/recipes/Walk_Into_Run.json" };
      expect(await call("recipe.compile", walk)).toMatchObject({ status: "usage", error: { code: "E_TIER", message: expect.stringMatching(/^"STYLE100\/Neutral_Walk" is in STYLE100, a cc-by set, and this game sees only cc0: add "cc-by" to "tiers" in game.json/) } });
      writeFileSync(join(cwd, "game.json"), '{"tiers": ["cc0", "cc-by"]}');
      const run = await call("recipe.compile", walk);
      expect([run.status, run.data!.license, run.data!.credit, run.lines[1]]).toEqual(["ok", "CC-BY-4.0", "100STYLE, Mason, Starke and Komura (CC BY 4.0)", expect.stringMatching(/^credit owed \(CC-BY-4.0\): 100STYLE.*`license.check --clips/)]);
      expect(hintedCalls(run.lines[1]!)).toEqual([{ call: expect.any(String), tool: "license.check", args: { clips: ["check-output/recipe.compile/Walk_Into_Run.clip.json"] } }]);
    }));

  it("graph.validate: a misspelt clip and state, a cc-by clip, a recipe state and a missing copy each with the fix that finds it; with the recipe's file given, or a WORKSHOP copy named, it checks", () =>
    inCwd(async (call, cwd) => {
      const g = loco();
      [g.states.idle!.clip, g.states.land!.clip, g.states.air!.clip, g.transitions[1]!.to, g.layers[0]!.states.jab] = [`${Q}Idle_Lop`, "STYLE100/Neutral_Walk", "WORKSHOP/Nope", "mov", { recipe: "RECIPES/Jab_Left" }];
      const r = await call("graph.validate", { graph: JSON.stringify(g) });
      expect([r.status, r.verdict, r.data!.layers, r.next]).toEqual(["findings", "graph.validate GRAPHS/Locomotion (the graph's JSON): FAIL, 5 issues", [], "fix each issue as its fix says, then `graph.validate <the graph's JSON>` again"]);
      expect(issues(r)).toEqual([
        `G-E009 states.idle: did you mean "${Q}Idle_Loop"? or pass its clip file in clips`,
        "G-E009 states.air: no such copy: `fix <a library clip> --save_as WORKSHOP/Nope` makes it",
        'G-E009 states.land: add "cc-by" to "tiers" in game.json (STYLE100 is a cc-by set; this game sees cc0)',
        "G-E003 transitions.1.to: one of idle, move, jump, air, land",
        "G-E009 layers.0.states.jab: pass its clip file in clips (recipe.compile writes a recipe's)",
      ]);
      // the compiled recipe's file in clips, named in hints as given; the same clip as JSON, as <the clip's JSON>
      const ok = loco(), path = (await call("recipe.compile", { recipe: "spec/recipes/Jab_Left.json" })).data!.path as string, sim = (clips: string[]) => [{ graph: "ok.json", script: "Locomotion-sim.json", clips }];
      ok.layers[0]!.states.jab = { recipe: "RECIPES/Jab_Left" };
      writeFileSync(join(cwd, "ok.json"), JSON.stringify(ok));
      for (const [clip, named] of [[path, path], [readFileSync(join(cwd, path), "utf8"), "<the clip's JSON>"]]) {
        const v = await call("graph.validate", { graph: "ok.json", clips: [clip] });
        expect([v.status, v.data, hintedCalls(v.next).map((h) => h.args)]).toEqual(["ok", expect.objectContaining({ ok: true, clips: 8, licenses: { "CC0-1.0": 8 } }), sim([named])]);
      }
      // a WORKSHOP copy the graph names is read from the workshop, as recipe.compile reads one
      mkdirSync(join(cwd, "workshop"));
      writeFileSync(join(cwd, "workshop/Mine.json"), JSON.stringify({ ...JSON.parse(text(`library/sets/${Q}Idle_Loop.json`)), id: "WORKSHOP/Mine" }));
      ok.states.idle!.clip = "WORKSHOP/Mine";
      expect((await call("graph.validate", { graph: JSON.stringify(ok), clips: [path] })).verdict).toMatch(/: PASS, 2 layers, 7 states, 10 transitions, 8 clips/);
      expect((await call("graph.validate", { graph: "{nope" })).error).toMatchObject({ code: "E_JSON", message: expect.stringMatching(/^the graph is not JSON/) });
      expect((await call("graph.validate", { graph: L, clips: Array(64).fill("a.json") })).error!.code).toBe("E_PATH"); // 64 taken, each then read
      expect((await call("graph.validate", { graph: L, clips: Array(65).fill("a.json") })).error).toEqual({ code: "E_ARGS", message: "clips takes at most 64 clips, not 65" });
    }));

  it("graph.sim: the example script's trace matched byte for byte, its strike without a hit event named first, a filmstrip", () =>
    inCwd(async (call, cwd) => {
      const r = await call("graph.sim", { graph: L, script: "spec/sims/Walk_Run_Jump.json", expect: "spec/sims/Walk_Run_Jump.trace.json" });
      expect([r.status, r.data!.matches, r.data!.steps, (r.data!.states as Row[]).map((s) => `${s.layer}:${s.state}`), r.lines[0], r.images.map((i) => [i.width, i.height, i.path])]).toEqual([
        "findings", true, 510, ["base:move", "base:jump", "base:air", "base:land", "base:move", "upper:jab", "upper:none", "base:idle"],
        `${Q}Punch_Jab plays (jab) with a measured strike at 0.147 s and no hit event, so no hit window opens: add one (a recipe's events step)`, [[1294, 200, "check-output/graph.sim/Walk_Run_Jump.png"]],
      ]);
      expect(readFileSync(join(cwd, r.data!.trace as string), "utf8")).toBe(text("spec/sims/Walk_Run_Jump.trace.json"));
      expect(hintedCalls(r.next).filter((h) => h.problem)).toEqual([]);
    }));

  it("graph.sim: a hit window from a clip's own event, on a character file; a trace that differs, run again as given; a strike with no hit event; refusals; writes only its own", () =>
    inCwd(async (call, cwd) => {
      const g = loco(), mine = { ...JSON.parse(text(`library/sets/${Q}Punch_Jab.json`)), id: "MINE/Jab", events: [{ t: 0.147, name: "hit", dur: 0.1 }] };
      g.layers[0]!.states.jab!.clip = "MINE/Jab";
      writeFileSync(join(cwd, "g.json"), JSON.stringify(g));
      writeFileSync(join(cwd, "short one.json"), SHORT);
      writeFileSync(join(cwd, "my jab.json"), JSON.stringify(mine));
      cpSync(join(cwd, "spec/vectors/tier1b/rigify.gltf"), join(cwd, "my rig.gltf"));
      const r = await call("graph.sim", { graph: "g.json", script: "short one.json", clips: ["my jab.json"], character: "my rig.gltf", expect: "spec/sims/Walk_Run_Jump.trace.json" });
      expect(r).toMatchObject({ status: "findings", data: { character: "'my rig.gltf'", steps: 36, matches: false, diff: 'script: expected "SIMS/Walk_Run_Jump", got "SIMS/Short"', warnings: [], hits: [{ t0: 0.217, t1: 0.3, layer: "upper", state: "jab", clip: "MINE/Jab" }] }, images: [] });
      // its hints run it again as given (a script, character and clip file the shell would split), then with the trace's
      // copy
      const as = { graph: "g.json", script: "short one.json", character: "my rig.gltf", clips: ["my jab.json"] };
      expect([r.lines[0], hintedCalls(r.next).map((h) => h.args)]).toEqual([`trace differs: ${r.data!.diff}`, [{ ...as, expect: "spec/sims/Walk_Run_Jump.trace.json" }, { ...as, expect: "Short.trace.json" }]]);
      // a strike with no hit event alone makes findings (the sensors warn), its hint the same call again
      const jab = await call("graph.sim", { graph: L, script: "short one.json" });
      expect([jab.status, (jab.data!.sensors as Row).verdict, (jab.data!.warnings as string[]).length, hintedCalls(jab.next).map((h) => h.args)]).toEqual(["findings", "warn", 1, [{ graph: L, script: "short one.json" }]]);
      // a script and character by absolute paths: the hint names each by its placeholder, the working directory nowhere
      const abs = await call("graph.sim", { graph: L, script: join(cwd, "short one.json"), character: join(cwd, "my rig.gltf") });
      expect([abs.status, abs.next.match(/`[^`]+`/g), JSON.stringify(abs).includes(cwd)]).toEqual(["findings", [`\`graph.sim ${L} --script <the script's file> --character <the character's file>\``], false]);
      // a sprint from standing fails the sensors on tiny (its pops): the findings' cut counted, the call that lists them
      // named, no filmstrip named
      writeFileSync(join(cwd, "sprint.json"), JSON.stringify({ format: "2.0", id: "SIMS/Sprint", dur: 1, film: 0, input: [{ t: 0.1, set: { speed: 6 } }] }));
      const fast = await call("graph.sim", { graph: L, script: "sprint.json" });
      expect([fast.status, fast.data!.more, fast.lines.at(-2), fast.next.split(";")[0], hintedCalls(fast.next).map((h) => h.args)]).toEqual([
        "findings", { findings: 3 }, `more: 3 findings (\`graph.sim ${L} --script sprint.json --verbose\` lists them)`, "each finding names its time, and the states rows what played then", [{ graph: L, script: "sprint.json" }],
      ]);
      const typo = await call("graph.sim", { graph: L, script: JSON.stringify({ format: "2.0", id: "SIMS/Bad", dur: 2, input: [{ t: 0.5, trigger: "jumpp" }] }) });
      expect([typo.status, typo.verdict, issues(typo), typo.data!.trace]).toEqual(["findings", "graph.sim SIMS/Bad (the script's JSON) on tiny: FAIL, 1 issue; not run", ["S-E003 input.0.trigger: jump, punch"], null]);
      expect((await call("graph.sim", { graph: L, script: SHORT, character: "gen-x" })).error).toEqual({ code: "E_ARGS", message: "gen-x is not a character: a generated one is gen-<seed>, its seed a whole number (gen-3)" });
      writeFileSync(join(cwd, "bad.gltf"), '{"asset":{"version":"2.0"}}');
      expect((await call("graph.sim", { graph: L, script: SHORT, character: join(cwd, "bad.gltf") })).error!.message).toMatch(/^the character's file: [^/<>]*$/);
      // a script file that is no JSON named as clips.ts's prose names a file: "the script's file" for an absolute path,
      // else as given
      writeFileSync(join(cwd, "bad one.json"), "{nope");
      for (const [script, named] of [[join(cwd, "bad one.json"), /^the script's file is not JSON: [^/]*$/], ["bad one.json", /^the script 'bad one\.json' is not JSON: /]] as const) expect((await call("graph.sim", { graph: L, script })).error).toEqual({ code: "E_JSON", message: expect.stringMatching(named) });
      const long = JSON.stringify({ format: "2.0", id: "SIMS/Long", dur: 600, rate: 240, input: [] });
      expect((await call("graph.sim", { graph: L, script: long })).error).toEqual({ code: "E_ARGS", message: "the script runs 144000 steps (dur 600 s at rate 240), past the 36000 graph.sim takes: shorten dur or lower rate" });
      // its cost bounded at once, by what the graph and script hold: 501 layers (the base and 500, a 2-point blend each)
      // on a 60 s script; a blend of 1,000 points (past the most one blend takes), and one of 64 (the clips it plays at
      // once, each a step); 20,000 transitions, one of 200,000 conditions, and one from a list of 10,000 states (each
      // read every step); 1,001 parameters (each read every step), and 1,000 with one number the script eases in
      const minute = JSON.stringify({ format: "2.0", id: "SIMS/Minute", dur: 60, film: 0, input: [] }), idle = { clip: `${Q}Idle_Loop` };
      const blend = (n: number) => ({ blend: { param: "speed", points: Array.from({ length: n }, (_, i) => ({ at: i, clip: i % 2 ? `${Q}Jog_Fwd_Loop` : `${Q}Walk_Loop` })) } });
      const layer = (i: number) => ({ name: `l${i}`, start: "a", states: { a: blend(2) }, transitions: [], weight: 0.5 });
      const graph = (layers: number, transitions: number, more: { when?: number; from?: number; base?: object; params?: number } = {}) => JSON.stringify({
        format: "2.0", id: "GRAPHS/Big", name: "Big", parameters: Object.fromEntries([["speed", { type: "number", value: 1 }], ...Array.from({ length: (more.params ?? 1) - 1 }, (_, i) => [`p${i}`, { type: "number" }])]), start: "idle", states: { idle: more.base ?? idle, idle2: idle },
        transitions: Array.from({ length: transitions }, (_, i) => ({ from: more.from ? Array.from({ length: more.from }, () => "idle") : "idle", to: "idle2", when: Array.from({ length: more.when ?? 1 }, () => ({ param: "speed", op: ">", value: 100 + i })) })),
        layers: Array.from({ length: layers }, (_, i) => layer(i)),
      });
      const costs = async (g: string, script = minute) => (await call("graph.sim", { graph: g, script })).error;
      const per = (what: string, cut: string) => ({ code: "E_ARGS", message: `${what}: ${cut}, or shorten dur or lower rate` });
      expect(await costs(graph(500, 1))).toEqual(per("the run plays 1001 clips at once (each layer's widest state: a 2D blend's points, a 1D blend's 2 and 1 for each 64) × 3600 steps, past the 144000 clip steps graph.sim takes (4 clips × 36000 steps)", "use fewer layers or blend points"));
      expect(await costs(graph(0, 1, { base: blend(1000) }))).toEqual({ code: "E_ARGS", message: "states.idle.blend has 1000 points, past the 64 one blend graph.sim plays takes: use fewer points" });
      // a 2D blend weighs every point (64: 64 clips at once); a 1D blend two at most, its others' keys still read (2, and 1
      // for each 64: 64 points, 3), so 64 of them pass on a minute, and 5 with an upper layer on the longest script
      const blend2 = (n: number) => ({ blend: { params: ["speed", "p0"], points: Array.from({ length: n }, (_, i) => ({ at: [i, i % 2], clip: i % 2 ? `${Q}Jog_Fwd_Loop` : `${Q}Walk_Loop` })) } });
      expect(await costs(graph(0, 1, { base: blend2(64), params: 2 }))).toEqual(per("the run plays 64 clips at once (each layer's widest state: a 2D blend's points, a 1D blend's 2 and 1 for each 64) × 3600 steps, past the 144000 clip steps graph.sim takes (4 clips × 36000 steps)", "use fewer layers or blend points"));
      const longest = { format: "2.0", id: "SIMS/Longest", dur: 600, input: [] } as unknown as Parameters<typeof runCost>[2], upper = [{ name: "upper", start: "a", mask: "upper", states: { a: idle }, transitions: [] }];
      const cost = (g: G.Graph, n: number) => runCost(G.layersOf(g), Object.keys(g.parameters ?? {}).length, longest, n);
      expect([cost(JSON.parse(graph(0, 1, { base: blend(64) })) as G.Graph, 3600), cost({ ...JSON.parse(graph(0, 1, { base: blend(5) })), layers: upper } as G.Graph, 36_000)]).toEqual([undefined, undefined]);
      const tests = (n: number) => `the run tests ${n} transition terms (each transition 1, and its conditions and the states it is from) × 3600 steps, past the 36000000 graph.sim takes (1000 terms × 36000 steps)`;
      expect(await costs(graph(0, 20_000))).toEqual(per(tests(40_000), "use fewer transitions or conditions"));
      expect(await costs(graph(0, 1, { when: 10_000 }))).toEqual(per(tests(10_001), "use fewer transitions or conditions"));
      expect(await costs(graph(0, 1, { from: 10_000 }))).toEqual(per(tests(10_002), "use fewer transitions or conditions"));
      const reads = (k: number, n: number) => per(`the run reads ${k} parameters ${n} times (each step, and each number the script eases in), past the 3600000 parameter reads graph.sim takes (100 parameters × 36000 steps)`, "use fewer parameters");
      const eased = JSON.stringify({ format: "2.0", id: "SIMS/Eased", dur: 60, film: 0, input: [{ t: 1, set: { speed: 2 }, over: 1 }] });
      expect([await costs(graph(0, 1, { params: 1001 })), await costs(graph(0, 1, { params: 1000 }), eased)]).toEqual([reads(1001, 3600), reads(1000, 3601)]);
      // what its fades play out, by a run without poses first, charged apart from its steady clips: a state left for
      // another every step, each fade cut (a 32-point 2D blend: 32 clips at once, 4 states fading out with it), on 5 s
      const fades = JSON.stringify({ format: "2.0", id: "GRAPHS/Fades", name: "Fades", parameters: { speed: { type: "number", value: 0.5 }, p0: { type: "number", value: 0.5 } }, start: "a", states: { a: blend2(32), b: blend2(32) }, transitions: [{ from: "a", to: "b", fade: 10, interruptible: true }, { from: "b", to: "a", fade: 10, interruptible: true }] });
      expect(await costs(fades, JSON.stringify({ format: "2.0", id: "SIMS/Third", dur: 5, film: 0, input: [] }))).toEqual(per("the run's fades (300 transitions taken) play up to 38400 clip steps more than its steady ones, past the 36000 graph.sim takes beyond them (1 clip × 36000 steps)", "take fewer transitions, or shorter fades"));
      // while the shipped graphs pass at the longest script (Locomotion's 4 clips at once at the limit; graph.sim's fade
      // bound on it in the next test), and Sword_Combo runs a combo through its fades
      for (const f of ["spec/graphs/Locomotion.json", "spec/graphs/Sword_Combo.json"]) expect(cost(JSON.parse(text(f)) as G.Graph, 36_000)).toBeUndefined();
      const combo = JSON.stringify({ format: "2.0", id: "SIMS/Combo", dur: 3, film: 0, input: [0.2, 0.6, 1.0].map((t) => ({ t, trigger: "attack" })) });
      expect(await call("graph.sim", { graph: "spec/graphs/Sword_Combo.json", script: combo })).toMatchObject({ status: "findings", data: { steps: 180, states: [{ state: "a" }, { state: "b" }, { state: "c" }] } });
      for (const bad of ["[1]", '{"script":"SIMS/Short","states":[]}']) expect((await call("graph.sim", { graph: L, script: SHORT, expect: bad })).error).toEqual({ code: "E_JSON", message: "the expected trace is not one: give a trace.json graph.sim wrote" });
      expect([readdirSync(join(cwd, "check-output")), readdirSync(join(cwd, "check-output/graph.sim"))]).toEqual([["graph.sim"], ["Combo.trace.json", "Short.trace.json", "Sprint.trace.json"]]);
    }));

  it("graph.sim: the sensors' findings whole, five of them and the call that lists them, every one with verbose: true (16 here, past simulate's old 12)", () =>
    inCwd(async (call, cwd) => {
      // a sprint and a stop on tiny: 8 fails and 8 warns
      writeFileSync(join(cwd, "stop.json"), JSON.stringify({ format: "2.0", id: "SIMS/Stop", dur: 2, film: 0, input: [{ t: 0.1, set: { speed: 6 } }, { t: 1.1, set: { speed: 0 } }] }));
      const [five, every] = [await call("graph.sim", { graph: L, script: "stop.json" }), await call("graph.sim", { graph: L, script: "stop.json", verbose: true })];
      const found = (r: Reply<Row>) => r.data!.findings as { level: string; metric: string; message: string }[], said = (r: Reply<Row>) => found(r).map((f) => `${f.level.toUpperCase()} ${f.metric}: ${f.message}`);
      expect([five.verdict.match(/sensors FAIL \([^)]*\)/)![0], found(five).length, five.data!.more, found(every).length, every.data!.more]).toEqual(["sensors FAIL (8 fail, 8 warn)", 5, { findings: 11 }, 16, undefined]);
      // the more line names the call that lists every one, which parses
      const cut = five.lines.find((l) => l.startsWith("more: 11 findings"))!;
      expect(hintedCalls(cut).map((h) => [h.tool, h.args, h.problem])).toEqual([["graph.sim", { graph: L, script: "stop.json", verbose: true }, undefined]]);
      // every message whole, in the data and the lines alike, the five the first of the sixteen
      expect([found(five), every.lines.filter((l) => /^(FAIL|WARN) /.test(l))]).toEqual([found(every).slice(0, 5), said(every)]);
      expect([found(every).filter((f) => f.message.endsWith("...")).length, found(every).some((f) => f.message.length > 90), every.lines.some((l) => l.startsWith("more: "))]).toEqual([0, true, false]);
    }));

  it("graph.sim: a generated character, gen-<seed>, run with no file (D119), its hint naming it as given", () =>
    inCwd(async (call) => {
      const r = await call("graph.sim", { graph: L, script: SHORT, character: "gen-3" });
      expect([r.status, r.verdict, r.data!.character, r.data!.steps, (r.data!.states as Row[]).map((s) => `${s.layer}:${s.state}`), r.next.match(/`[^`]+`/g)]).toEqual([
        "findings", expect.stringMatching(/^graph\.sim SIMS\/Short \(the script's JSON\) on gen-3: 36 steps, idle > upper:jab; /), "gen-3", 36, ["upper:jab"], [`\`graph.sim ${L} --script <the script's JSON> --character gen-3\``],
      ]);
    }));

  it("graph.sim: a held clip played at several times at once charged by the poses it decodes again, refused after a run without poses; Locomotion's longest run takes its transitions", () =>
    inCwd(async (call) => {
      // Idle_Loop retimed to 15 s (both feet held throughout: 15.4 s reread at its most, 30.8 s each foot's own) in two
      // states left for each other every step, fades cut: up to 5 times at once, its pose cache cleared every step,
      // refused after a run without poses (the verifier's 480 s script, about 19 minutes unbounded, is refused the same
      // way: 28,800 steps, 8,316,000 clip steps charged)
      const made = await call("recipe.compile", { recipe: JSON.stringify({ format: "2.0", id: "RECIPES/Idle_15", steps: [{ op: "clip", id: `${Q}Idle_Loop` }, { op: "retime", in: "s1", dur: 15 }] }) });
      const idle = { clip: "RECIPES/Idle_15" }, held = (graph: object, dur: number) => call("graph.sim", { graph: JSON.stringify({ format: "2.0", id: "GRAPHS/Held", name: "Held", parameters: {}, start: "a", ...graph }), script: JSON.stringify({ format: "2.0", id: "SIMS/Held", dur, film: 0, input: [] }), clips: [made.data!.path as string] });
      const again = (k: number, layers: string, steps: number, cost: number) => ({ code: "E_ARGS", message: `the run may play RECIPES/Idle_15 at ${k} times at once (in ${layers}), their holds ${(k * 15.4).toFixed(3)} s reread a step, past the 16 s one clip's poses keep: over ${steps} steps its poses decoded again cost ${cost} clip steps, past the 36000 graph.sim takes beyond its steady ones: give those states clips whose feet hold less (or each its own copy, under another id), or take fewer transitions between them, or shorten dur or lower rate` });
      const cutting = { states: { a: idle, b: idle }, transitions: [{ from: "a", to: "b", interruptible: true }, { from: "b", to: "a", interruptible: true }] };
      // on 20 s, where its fades alone (4,800 clip steps) pass: about 90 s unbounded
      const cut = await held(cutting, 20);
      expect([cut.status, cut.error]).toEqual(["usage", again(5, "base", 1200, 346_500)]);
      // two layers that plant it (a full-body one over the base): twice at once at every step
      const over = (L: object) => ({ states: { a: idle }, transitions: [], layers: [{ name: "l1", start: "x", weight: 0.5, states: { x: { ...idle, at: 7.5 } }, transitions: [], ...L }] });
      expect((await held(over({}), 60)).error).toEqual(again(2, "base and l1", 3600, 415_800));
      // charged by what graph.sim's run without poses gives: none for a layer over the upper body alone (no feet planted);
      // two states sharing it with uncut fades twice at once over their fade steps (12 a transition taken), so 10
      // transitions pass and 30 don't
      const r15 = { held: 15.4, each: 30.8, at: 0.3, stretches: [] }, layers = (g: object) => G.layersOf({ format: "2.0", id: "GRAPHS/Held", parameters: {}, start: "a", ...g } as G.Graph);
      const taken = (k: number) => Array.from({ length: k }, (_, i) => ({ layer: "base", from: i % 2 ? "b" : "a" }));
      expect(() => faded(layers(over({ mask: "upper" })), [], 3600, 60, () => r15)).not.toThrow();
      const uncut = layers({ states: { a: idle, b: idle }, transitions: [{ from: "a", to: "b" }, { from: "b", to: "a" }] });
      expect(() => faded(uncut, taken(10), 3600, 60, () => r15)).not.toThrow();
      expect(() => faded(uncut, taken(30), 3600, 60, () => r15)).toThrow(/^the run may play RECIPES\/Idle_15 at 2 times at once \(in base\), their holds 30\.800 s reread a step, .*: over 360 steps its poses decoded again cost 41580 clip steps/);
      // Locomotion on the longest script, its 4 clips at once at MAX_CLIP_STEPS, walking, jogging and stopping every 10 s
      // (120 transitions): graph.sim's bounds as it takes them (what its graph holds, then by its run without poses what
      // its fades and its clips at several times at once add) pass
      const g = JSON.parse(text(L)) as G.Graph, Ls = G.layersOf(g), lib = openLibrary({ tiers: ["cc0"] }), seen = new Map<string, AnimClip>(), rereads = new Map<string, Reread>();
      const clips = (id: string) => seen.get(id) ?? seen.set(id, ((c) => playable(c.clip, c.rest))(lib.clip(id))).get(id);
      for (const id of new Set(Ls.flatMap((x) => Object.values(x.states).flatMap(G.clipsOf)))) rereads.set(id, boundHolds(clips(id)!, id));
      const walks = { format: "2.0", id: "SIMS/Walks", dur: 600, root: "in-place", warp: "warp", input: Array.from({ length: 60 }, (_, i) => [{ t: i * 10 + 0.3, set: { speed: 1.4 }, move: 1, over: 0.5 }, { t: i * 10 + 3, set: { speed: 3.2 }, move: 3, over: 1 }, { t: i * 10 + 5.5, set: { speed: 0 }, move: 0, over: 0.5 }]).flat() } as SimScript;
      const entered = simulate({ graph: g, script: walks, body: bind(TINY), clips, poses: false }).trace.states;
      expect([runCost(Ls, Object.keys(g.parameters ?? {}).length, walks, 36_000), entered.filter((e) => e.from !== null).length, faded(Ls, entered, 36_000, 60, (id) => rereads.get(id))]).toEqual([undefined, 120, undefined]);
    }));

  it("graph.sim: a character whose bones' names no table knows refused (E_RIG), then run with the patch its retarget.inspect call gives, the hints keeping the mapping", () =>
    inCwd(async (_call, cwd) => {
      // tier 1b's rig with every name reversed ("pelvis" "b_sivlep") and its right leg off the pelvis: its shape names
      // only some required bones
      const rig = JSON.parse(text("spec/vectors/tier1b/rig.gltf")) as { nodes: { name: string; children?: number[] }[] }, reg = new Registry([...COMPOSE, ...RETARGET]), host = nodeHost(cwd);
      const rev = (b: string) => `b_${[...b].reverse().join("")}`, on = (tool: string, args: object) => reg.call(tool, args, { host, form: "cli" }) as Promise<Reply<Row>>;
      for (const n of rig.nodes) n.name = rev(n.name);
      rig.nodes[1]!.children = rig.nodes[1]!.children!.filter((k) => rig.nodes[k]!.name !== "b_r_hgiht");
      writeFileSync(join(cwd, "my rig.gltf"), JSON.stringify(rig));
      writeFileSync(join(cwd, "short one.json"), SHORT);
      const sim = (mapping?: object) => on("graph.sim", { graph: L, script: "short one.json", character: "my rig.gltf", ...(mapping ? { mapping } : {}) });
      const refused = await sim();
      expect([refused.status, refused.error?.code, refused.error?.message]).toEqual(["error", "E_RIG", expect.stringMatching(/^'my rig\.gltf': head, leftUpperArm, .* not mapped; `retarget\.inspect 'my rig\.gltf'` gives the patch: /)]);
      // the call it names gives the patch, each bone to fill in; filled with each bone's own (the unreversed rig's), the
      // run takes it as mapping, and its hint runs it again with it
      const [see] = hintedCalls(refused.error!.message), given = (await on(see!.tool!, see!.args!)).data!.patch as { bones: Record<string, string | null> };
      const own = ((await on("retarget.inspect", { character: "spec/vectors/tier1b/rig.gltf" })).data!.patch as { bones: Record<string, string> }).bones;
      const patch = { bones: Object.fromEntries(Object.keys(given.bones).map((h) => [h, rev(own[h]!)])) };
      const ran = await sim(patch);
      expect([ran.status, ran.data!.character, ran.data!.steps, hintedCalls(ran.next).map((h) => h.args)]).toEqual(["findings", "'my rig.gltf'", 36, [{ graph: L, script: "short one.json", character: "my rig.gltf", mapping: patch }]]);
    }));
});
