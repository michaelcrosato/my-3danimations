// Every tool's first example runs as written in an empty directory (the fresh-install finding): the call
// `m3a help <tool>`'s next gives, which is the example MCP's tools/list sends in its schema, split at its `&&` (the
// example that writes a file it reads first, cli.ts writtenBy) and each part run through the CLI in a working directory
// that holds nothing, as a project that installed m3a holds none of this repository's files; each replies as its
// example expects (ok, or the findings it shows on purpose), never a usage error. The manual's documents the compose
// tools' examples name by id (samples.ts) are the manual's blocks; a file that isn't there is refused with what to give
// instead, never with the help whose example named it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { help, runCli, writtenBy } from "../src/cli.ts";
import { nodeHost } from "../src/node.ts";
import { nodeContributor, nodeReviewHost } from "../src/node/intake.ts";
import { EXIT } from "../src/registry/index.ts";
import { tools } from "../src/tools/index.ts";
import { SAMPLES } from "../src/tools/samples.ts";
import { exampleCwd, hintedCalls, ROOT, words } from "./helpers/surfaces.ts";

/** A command line run through the CLI in `cwd`: its exit code and its text (its intake stores the local ones, whatever
 *  the shell's M3A_INTAKE_* and M3A_CONTRIBUTOR* say). */
async function m3a(cwd: string, argv: readonly string[]): Promise<{ code: number; text: string }> {
  let text = "";
  const host = { ...nodeHost(cwd), intake: () => nodeReviewHost(cwd, { env: {} }), contributor: () => nodeContributor(cwd, {}) };
  const code = await runCli(tools, argv, { print: (x) => void (text += x), write: () => {}, host });
  return { code, text };
}

describe("every tool's first example in an empty directory", () => {
  it("runs as `m3a help <tool>` gives it, each part replying as its example expects", async () => {
    const ran: string[] = [];
    for (const t of tools.list()) {
      const next = help(tools, t.name).next, calls = next.replace(/^run an example: /, "").split(" && ");
      expect(next, t.name).toMatch(/^run an example: m3a /);
      // the example that writes a file this one reads, then this one; nothing else in the directory
      const steps = [...(writtenBy(tools, t, t.examples[0]!.args) ? [writtenBy(tools, t, t.examples[0]!.args)!] : []), t];
      expect(calls.length, next).toBe(steps.length);
      const { cwd, rm } = exampleCwd(false);
      try {
        for (const [i, line] of calls.entries()) {
          const [bin, ...argv] = words(line), r = await m3a(cwd, argv), want = EXIT[steps[i]!.examples[0]!.expect ?? "ok"];
          expect([bin, argv[0], r.code, r.text.includes("usage error")], `${line}\n${r.text}`).toEqual(["m3a", steps[i]!.name, want, false]);
        }
      } finally {
        rm();
      }
      ran.push(t.name);
    }
    expect(ran).toEqual(tools.list().map((t) => t.name));
  }, 30_000);

  it("chains only where a file comes from another tool's first example: import after export, graph.sim after recipe.compile", () => {
    const chained = tools.list().flatMap((t) => ((by) => (by ? [`${by.name} > ${t.name}`] : []))(writtenBy(tools, t, t.examples[0]!.args)));
    expect(chained).toEqual(["recipe.compile > graph.sim", "export > import"]);
    expect(help(tools, "import").next).toBe("run an example: m3a export QUATERNIUS_3D2DGE/Walk_Loop --character=tiny && m3a import check-output/export/QUATERNIUS_3D2DGE_Walk_Loop-on-tiny.vrma --license=CC0-1.0");
  });

  it("refuses a file that isn't there with what to give instead, not the help whose example named it", async () => {
    const { cwd, rm } = exampleCwd(false);
    try {
      const nope = await tools.call("graph.validate", { graph: "spec/graphs/Locomotion.json" }, { host: nodeHost(cwd) });
      const later = await tools.call("import", tools.get("import")!.examples[0]!.args, { host: nodeHost(cwd), form: "cli" });
      expect([nope.status, nope.error?.code, nope.next]).toEqual(["usage", "E_PATH", "give a file the working directory holds, or what it holds: a recipe, graph, script or clip as its JSON text"]);
      expect([later.status, later.next]).toEqual(["usage", "`export QUATERNIUS_3D2DGE/Walk_Loop --character=tiny` writes it from the example's input; your own input in its place writes yours"]);
      // MCP's graph_sim example reads the clip recipe.compile's example writes: the reply names that call as MCP makes it
      const sim = await tools.call("graph.sim", tools.get("graph.sim")!.examples[0]!.args, { host: nodeHost(cwd), form: "mcp" });
      expect(sim.next).toBe('`recipe_compile {"recipe":"KNIGHT/Slash_Hit"}` writes it from the example\'s input; your own input in its place writes yours');
      // any other file there (a leading ./ too) names the tool that writes them, and where its arguments are listed
      const other = async (form: "cli" | "mcp" | "api") => (await tools.call("graph.validate", { graph: "./check-output/recipe.compile/Other.clip.json" }, { host: nodeHost(cwd), form })).next;
      expect(await other("cli")).toBe("`recipe.compile` writes the files under check-output/recipe.compile/: run it first on what makes this one (`help recipe.compile` lists its arguments)");
      expect([await other("mcp"), await other("api")]).toEqual([
        "`recipe_compile` writes the files under check-output/recipe.compile/: run it first on what makes this one (`recipe_compile`'s inputSchema lists its arguments)",
        '`recipe.compile` writes the files under check-output/recipe.compile/: run it first on what makes this one (`tools.get("recipe.compile").schema` lists its arguments)',
      ]);
      // a character has no JSON text: it may be a generated one instead
      const glb = await tools.call("retarget.inspect", { character: "knight.glb" }, { host: nodeHost(cwd) });
      expect([glb.status, glb.next]).toEqual(["usage", "give a file the working directory holds; a character may also be tiny or a generated one (gen-7), which need none"]);
    } finally {
      rm();
    }
  });

  it("names the manual's documents by their ids, each the manual's block of that file", async () => {
    const manual = readFileSync(join(ROOT, "packages/tools/MANUAL.md"), "utf8"), blocks = new Map([...manual.matchAll(/```json (\S+)\n([\s\S]*?)```/g)].map((m) => [m[1]!, m[2]!]));
    const files = { recipe: "slash.json", graph: "knight.json", script: "knight-sim.json" } as const;
    for (const [kind, file] of Object.entries(files) as [keyof typeof files, string][]) {
      const [[id, text]] = Object.entries(SAMPLES[kind]) as [[string, string]];
      expect([JSON.parse(text), (JSON.parse(text) as { id: string }).id], `${kind} ${id}`).toEqual([JSON.parse(blocks.get(file)!), id]);
    }
    // the graph names the slash recipe.compile writes for its id: the fix says which call
    const { cwd, rm } = exampleCwd(false);
    try {
      const r = await tools.call("graph.validate", { graph: "GRAPHS/Knight" }, { host: nodeHost(cwd) });
      expect([r.status, (r.data as { issues: { code: string; fix: string }[] }).issues]).toEqual(["findings", [expect.objectContaining({ code: "G-E009", fix: "pass its clip file in clips (`recipe.compile KNIGHT/Slash_Hit` makes the manual's)" })]]);
      // compiled from the manual's id, the reply says the recipe was the manual's, built in
      const made = await tools.call("recipe.compile", { recipe: "KNIGHT/Slash_Hit" }, { host: nodeHost(cwd) });
      expect([made.status, made.lines[0]]).toEqual(["ok", "the manual's recipe KNIGHT/Slash_Hit, built in: give your recipe's file to compile your own"]);
    } finally {
      rm();
    }
  });

  it("names a project's own compiled clip of the graph's id before the manual's recipe, and says the built-in's", async () => {
    const { cwd, rm } = exampleCwd(false);
    try {
      // a project's own slash, the manual's id with another hit, compiled: the graph's fix names that file
      const own = JSON.parse(SAMPLES.recipe["KNIGHT/Slash_Hit"]!) as { steps: { add?: { t: number }[] }[] };
      own.steps[1]!.add![0]!.t = 0.3;
      const mine = await tools.call("recipe.compile", { recipe: JSON.stringify(own) }, { host: nodeHost(cwd) });
      expect([mine.status, mine.lines[0]]).toEqual(["ok", "wrote check-output/recipe.compile/Slash_Hit.clip.json: a graph state names it KNIGHT/Slash_Hit, the file given in clips"]);
      const r = await tools.call("graph.validate", { graph: "GRAPHS/Knight" }, { host: nodeHost(cwd) });
      expect((r.data as { issues: { fix: string }[] }).issues.map((i) => i.fix)).toEqual(["pass check-output/recipe.compile/Slash_Hit.clip.json in clips"]);
    } finally {
      rm();
    }
  });

  it("answers a clip tool given the manual's recipe, graph or script id with what it is and the call that compiles or runs it", async () => {
    const { cwd, rm } = exampleCwd(false), host = nodeHost(cwd);
    try {
      const said = async (tool: string, clip: string, form: "cli" | "mcp" = "cli") => ((r) => [r.status, r.error?.code, r.error?.message, r.next])(await tools.call(tool, { clip }, { host, form }));
      const compile = "`recipe.compile KNIGHT/Slash_Hit`", sim = "`graph.sim GRAPHS/Knight --script SIMS/Knight --clips '[\"check-output/recipe.compile/Slash_Hit.clip.json\"]'` runs it";
      // the tester's describe KNIGHT/Slash_Hit was answered "no set KNIGHT; did you mean MESH2MOTION/Slide_Exit"
      expect(await said("describe", "KNIGHT/Slash_Hit")).toEqual(["usage", "E_NO_CLIP", '"KNIGHT/Slash_Hit" is the manual\'s recipe, not a clip', `${compile} compiles it into check-output/recipe.compile/Slash_Hit.clip.json, the clip file to give in its place`]);
      expect((await said("describe", "KNIGHT/Slash_Hit", "mcp"))[3]).toBe('`recipe_compile {"recipe":"KNIGHT/Slash_Hit"}` compiles it into check-output/recipe.compile/Slash_Hit.clip.json, the clip file to give in its place');
      expect(await said("metrics", "GRAPHS/Knight")).toEqual(["usage", "E_NO_CLIP", '"GRAPHS/Knight" is the manual\'s graph, not a clip', `${compile} compiles the clip it plays; then ${sim}`]);
      expect(await said("sheet", "SIMS/Knight")).toEqual(["usage", "E_NO_CLIP", '"SIMS/Knight" is the manual\'s script, game input over time, not a clip', `${compile} compiles the clip it plays; then ${sim}`]);
      expect(hintedCalls(`${compile}; ${sim}`).map((h) => [h.tool, h.problem])).toEqual([["recipe.compile", undefined], ["graph.sim", undefined]]);
      // the recipe compiled as the hint says, its id names the file it wrote, and the graph's call needs nothing first
      expect((await tools.call("recipe.compile", { recipe: "KNIGHT/Slash_Hit" }, { host })).status).toBe("ok");
      expect(await said("describe", "KNIGHT/Slash_Hit")).toEqual(["usage", "E_NO_CLIP", 'no library clip "KNIGHT/Slash_Hit": check-output/recipe.compile/Slash_Hit.clip.json is the clip recipe.compile made of that id here', "give check-output/recipe.compile/Slash_Hit.clip.json in its place"]);
      expect((await said("metrics", "GRAPHS/Knight"))[3]).toBe(sim);
      // any other id still names the closest clip
      expect(await said("describe", "QUATERNIUS_3D2DGE/Walk_Lop")).toEqual(["usage", "E_NO_CLIP", 'no clip "QUATERNIUS_3D2DGE/Walk_Lop"; did you mean "QUATERNIUS_3D2DGE/Walk_Loop"?', "`help describe` lists its arguments and examples"]);
    } finally {
      rm();
    }
  });

  it("marks in help each example that names this repository's files", () => {
    const lines = help(tools, "graph.sim").lines.filter((l) => l.startsWith("  m3a "));
    expect(lines.map((l) => l.endsWith("(in m3a's own repository)"))).toEqual(tools.get("graph.sim")!.examples.map((e) => JSON.stringify(e.args).includes('"spec/')));
    expect(lines.some((l) => l.endsWith("(in m3a's own repository)"))).toBe(true);
  });
});
