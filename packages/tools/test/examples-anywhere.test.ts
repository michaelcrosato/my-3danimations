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
import { EXIT } from "../src/registry/index.ts";
import { tools } from "../src/tools/index.ts";
import { SAMPLES } from "../src/tools/samples.ts";
import { exampleCwd, ROOT, words } from "./helpers/surfaces.ts";

/** A command line run through the CLI in `cwd`: its exit code and its text. */
async function m3a(cwd: string, argv: readonly string[]): Promise<{ code: number; text: string }> {
  let text = "";
  const code = await runCli(tools, argv, { print: (x) => void (text += x), write: () => {}, host: nodeHost(cwd) });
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
      const later = await tools.call("import", tools.get("import")!.examples[0]!.args, { host: nodeHost(cwd) });
      expect([nope.status, nope.error?.code, nope.next]).toEqual(["usage", "E_PATH", "give a file the working directory holds; a recipe, graph, script or clip may be its JSON text instead, and a character tiny or a generated one (gen-7)"]);
      expect([later.status, later.next]).toEqual(["usage", "export writes check-output/export/: run it first (m3a help export gives a call that does)"]);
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
      expect([r.status, (r.data as { issues: { code: string; fix: string }[] }).issues]).toEqual(["findings", [expect.objectContaining({ code: "G-E009", fix: "`recipe.compile KNIGHT/Slash_Hit` writes its file; pass that in clips" })]]);
    } finally {
      rm();
    }
  });
});
