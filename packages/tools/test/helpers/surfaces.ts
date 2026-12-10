// The surface runner for the m3a tools (PLAN.md WP-7.2): each example of a group, in a fresh working directory seeded
// with the files examples name (and the file another tool's first example writes, by running it first: cli.ts
// writtenBy), through four surfaces of one registry (an edit's four calls sharing a request_id), all one reply with
// the calls it names in each surface's form (registry/command.ts): the API, the CLI in-process (its report.json and
// exit code), MCP (structuredContent valid against replySchema, isError; tools/list without outputSchema) and the
// console handle; the CLI's and MCP's text each its reply as render() writes it; and each call its next names (in
// backticks) runs as written there: the CLI's parsed as the m3a command parses it (common.ts call), MCP's and the API's
// read as a tool and its arguments in JSON, each within its tool's schema; and each text it carries cites only what an
// install carries (unshipped: the manual, by a section it has). Four calls an example, where WP-7.1's sweep makes
// eight: its own suite proves the verbose rendering.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import { commandLine, help, parseCall, runCli, writtenBy } from "../../src/cli.ts";
import { mcpName, mcpServer, mcpTool } from "../../src/mcp.ts";
import { nodeHost } from "../../src/node.ts";
import { nodeContributor, nodeReviewHost } from "../../src/node/intake.ts";
import { check, consoleHandle, describeTool, EXIT, memoryStore, Registry, render, replySchema, type Reply, type Tool } from "../../src/registry/index.ts";
import { tools } from "../../src/tools/index.ts";
import { exampleCwd, ROOT } from "./cwd.ts";

export { exampleCwd, ROOT, SEED } from "./cwd.ts";

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const ajv = new Ajv2020({ strict: false });

/** A command line's words as a POSIX shell splits them: '...' kept whole, "..." with \\ and \" escapes, \ escaping
 *  outside quotes. A quote left open throws, as a shell would refuse the line. A placeholder outside quotes, the
 *  caller's to fill (`<your reason>`, `<the clip's JSON>`: tools/common.ts arg leaves one unquoted), is one word. */
export function words(line: string): string[] {
  const open = (q: string) => new Error(`an unclosed ${q} in ${JSON.stringify(line)}`);
  const out: string[] = [];
  let w: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!, held = ch === "<" ? /^<[A-Za-z' ]+>/.exec(line.slice(i))?.[0] : undefined;
    if (/\s/.test(ch)) {
      if (w !== null) out.push(w);
      w = null;
      continue;
    }
    w ??= "";
    if (held !== undefined) {
      w += held;
      i += held.length - 1;
    } else if (ch === "'") {
      const end = line.indexOf("'", i + 1);
      if (end < 0) throw open("'");
      w += line.slice(i + 1, end);
      i = end;
    } else if (ch === '"') {
      for (i++; line[i] !== '"'; i++) {
        if (i >= line.length) throw open('"');
        w += line[i] === "\\" && /["\\]/.test(line[i + 1]!) ? line[++i] : line[i];
      }
    } else w += ch === "\\" ? line[++i] : ch;
  }
  if (w !== null) out.push(w);
  return out;
}

/** The manual's sections by their headings: what a reply's `the manual's "<section>"` names. */
const SECTIONS = new Set([...readFileSync(join(ROOT, "packages/tools/MANUAL.md"), "utf8").matchAll(/^## (.+)$/gm)].map((m) => m[1]!));
/** The documents an install carries that a reply may name: @m3a/tools's manual and skill (its package.json "files"). */
export const SHIPPED_DOCS: readonly string[] = ["MANUAL.md", "SKILL.md", "skills/m3a/SKILL.md"];

/** What a text cites that an install doesn't carry (D154's final check: replies citing spec/MOTION.md and
 *  spec/RECIPE.md): each Markdown file it names outside a URL but SHIPPED_DOCS (a repository's document goes by its URL,
 *  intake/types.ts repositoryFile), and each `the manual's "<section>"` the manual has no heading for. */
export function unshipped(text: string): string[] {
  const files = [...text.replace(/https?:\/\/\S+/g, "").matchAll(/(?<![\w./-])(?:[\w.-]+\/)*[\w-]+\.md\b/g)].map((m) => m[0]);
  const sections = [...text.matchAll(/the manual's "([^"]+)"/g)].map((m) => m[1]!).filter((s) => !SECTIONS.has(s));
  return [...files.filter((f) => !SHIPPED_DOCS.includes(f)), ...sections.map((s) => `the manual's "${s}"`)];
}

/** Every text a reply carries: its verdict, lines, error and next, and each string in its data. */
export function replyTexts(r: Reply): string[] {
  const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v !== null && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
  return [r.verdict, ...r.lines, r.error?.message ?? "", r.next, ...strings(r.data)];
}

/** Each call `next` (or a refusal's text) names, in backticks: its tool and the arguments the m3a command parses from
 *  it, or why not. A flag alone (`--if_revision X`) is set on the call just `made`, added or in place of its own. */
export function hintedCalls(next: string, made?: { tool: string; args: Record<string, unknown> }): { call: string; tool?: string; args?: Record<string, unknown>; problem?: string }[] {
  return [...next.matchAll(/`([^`]+)`/g)].map(([, c]) => {
    let said: string[];
    try {
      said = c!.startsWith("--") && made ? set(made, words(c!)) : words(c!);
    } catch (err) {
      return { call: c!, problem: (err as Error).message };
    }
    const [name = "", ...argv] = said, t = tools.get(name);
    // `help` and `help <tool>`: the m3a command's own, listing the tools or one tool's arguments
    if (name === "help") return argv.length === 0 || (argv.length === 1 && tools.get(argv[0]!)) ? { call: c!, tool: "help" } : { call: c!, problem: `help takes a tool's name, not ${JSON.stringify(argv.join(" "))}` };
    if (!t) return { call: c!, problem: `no tool ${JSON.stringify(name)}` };
    const args = parseCall(t, argv), problem = typeof args === "string" ? args : check(args, t.schema);
    return { call: c!, tool: t.name, ...(typeof args === "string" ? {} : { args }), ...(problem ? { problem } : {}) };
  });
}

/** The command line of the call `made`, with the flags `flags` set on it (in place of its own). */
function set(made: { tool: string; args: Record<string, unknown> }, flags: string[]): string[] {
  const own = new Set(flags.filter((w) => w.startsWith("--")).map((w) => w.slice(2).split("=")[0]!.replace(/-/g, "_")));
  return [...commandLine(tools.get(made.tool)!, Object.fromEntries(Object.entries(made.args).filter(([k]) => !own.has(k)))), ...flags];
}

/** Each call a text names in backticks in MCP's or the API's form (registry/command.ts), read as such: a tool's name in
 *  that form and its arguments as JSON (`retarget_apply {"character":"tiny"}` on MCP, `retarget.apply {...}` in the
 *  API), arguments to set on the call just `made` (`if_revision: "3f2a"`), a tool named alone, or where that surface
 *  lists the tools or a tool's arguments (`tools/list`; `tools.list()`, `tools.get("x").schema`). Each with its tool
 *  and the arguments it calls with, or why it is none of these (a call left in the CLI's form among them). */
export function formCalls(text: string, form: "mcp" | "api", made?: { tool: string; args: Record<string, unknown> }): { call: string; tool?: string; args?: Record<string, unknown>; problem?: string }[] {
  const named = (n: string) => tools.list().find((t) => (form === "mcp" ? mcpName(t.name) : t.name) === n);
  const within = (call: string, t: Tool, args: Record<string, unknown>) => {
    const problem = check(args, t.schema);
    return { call, tool: t.name, args, ...(problem ? { problem } : {}) };
  };
  return [...text.matchAll(/`([^`]+)`/g)].map(([, call]) => {
    const c = call!, space = c.indexOf(" "), t = named(space < 0 ? c : c.slice(0, space)), schema = /^tools\.get\("([^"]+)"\)\.schema$/.exec(c)?.[1];
    if (c === (form === "mcp" ? "tools/list" : "tools.list()")) return { call: c };
    if (form === "api" && schema !== undefined) return named(schema) ? { call: c, tool: schema } : { call: c, problem: `no tool ${JSON.stringify(schema)}` };
    if (t && space < 0) return { call: c, tool: t.name };
    let args: unknown;
    try {
      // a tool and its arguments, or arguments alone (name: JSON, comma-separated) set on the call just made
      args = JSON.parse(t ? c.slice(space + 1) : `{${c.replace(/(^|, )([a-z][a-z0-9_]*): /gi, '$1"$2": ')}}`);
    } catch {
      return { call: c, problem: t ? `${t.name}'s arguments are no JSON` : "neither a call nor arguments to set" };
    }
    if (typeof args !== "object" || args === null || Array.isArray(args)) return { call: c, problem: "its arguments are no JSON object" };
    if (t) return within(c, t, args as Record<string, unknown>);
    const on = made && tools.get(made.tool);
    return on ? within(c, on, { ...made.args, ...(args as Record<string, unknown>) }) : { call: c, problem: "arguments to set, and no call made" };
  });
}

/** How long one example's test may take (ms): its four surfaces each run the tool (graph.sim's example takes about
 *  2.2 s alone here, and went past Vitest's 5 s default under T1's parallel load). CPU work, never a wait. */
const EXAMPLE_MS = 30_000;

/** Registers the group's tests: every tool described the same on every surface, then one test per example. */
export function runExamples(group: readonly Tool[]): void {
  it(`${group.map((t) => t.name).join(", ")}: the same name, description and schema on every surface`, () => {
    const reg = new Registry(group), handle = consoleHandle(reg);
    for (const t of group) {
      const api = describeTool(t), m = mcpTool(t);
      expect({ name: m.title, description: m.description, params: m.inputSchema, edit: !m.annotations.readOnlyHint }).toEqual({ ...api, edit: api.edit || Boolean(t.writes) });
      expect([m.name, help(reg, t.name).data, handle.help(t.name)]).toEqual([mcpName(t.name), api, api]);
      expect(Object.keys(m).sort(), "tools/list sends no outputSchema (decision §8.2)").toEqual(["annotations", "description", "inputSchema", "name", "title"]);
    }
  });
  for (const t of group) {
    for (const [i, ex] of t.examples.entries()) {
      it(`${t.name} example ${i + 1} replies the same on every surface`, async () => {
        const { cwd, rm } = exampleCwd();
        try {
          // an edit's surfaces share a request_id (its schema example has none, so no agent copies a fixed key): the first
          // applies, the others reply the same
          const args = t.edit && ex.args.request_id === undefined ? { ...ex.args, request_id: `example-${t.name}-${i}` } : ex.args;
          // the Node host, its intake stores the local ones whatever the shell's M3A_INTAKE_* and M3A_CONTRIBUTOR* say
          // the group's tools, and every other m3a tool by name, as an install's registry holds them: a call a reply names
          // is written in MCP's and the API's form from its tool's schema
          const reg = new Registry([...group, ...tools.list().filter((x) => !group.some((g) => g.name === x.name))], { ...memoryStore(), durable: true }), verbose = args.verbose === true;
          const host = { ...nodeHost(cwd), intake: () => nodeReviewHost(cwd, { env: {} }), contributor: () => nodeContributor(cwd, {}) };
          // the example that writes a file this one reads first (cli.ts writtenBy: import's .vrma is export's)
          const by = writtenBy(tools, t, args);
          if (by) expect((await tools.call(by.name, by.examples[0]!.args, { host })).status, by.name).toBe(by.examples[0]!.expect ?? "ok");
          const api = await reg.call(t.name, args, { host });
          expect(api.status, api.verdict).toBe(ex.expect ?? "ok");
          let report = "null", text = "";
          const code = await runCli(reg, [...commandLine(t, args), "--json"], { print: (x) => void (text += x), write: (_p, x) => void (report = x), host });
          // one reply: the CLI's, as the tools write it, is the API's and MCP's with each call in their form
          const cli = JSON.parse(report) as Reply, mcp = reg.inForm(cli, "mcp"), made = { tool: t.name, args };
          expect([reg.inForm(cli, "api"), code]).toEqual([api, EXIT[api.status]]);
          expect(text).toBe(`${render(cli, { verbose, more: "rerun with --verbose", report: `check-output/${t.name}/report.json` })}\n`);
          // each call next names runs as written on its surface
          expect(hintedCalls(cli.next, made).filter((h) => h.problem), cli.next).toEqual([]);
          expect(formCalls(mcp.next, "mcp", made).filter((h) => h.problem), mcp.next).toEqual([]);
          expect(formCalls(api.next, "api", made).filter((h) => h.problem), api.next).toEqual([]);
          // a value it leaves to the caller says where it comes from (`<its license>`, `<the clip's JSON>`), never a bare
          // word no caller can fill (the tester's `<script>` and `<copy>`); a WORKSHOP copy's <Name> is the caller's own
          expect(cli.next.match(/<\w+>/g)?.filter((p) => p !== "<Name>") ?? [], cli.next).toEqual([]);
          // it cites what an install carries: the manual by a section it has, never the repository's spec/ or docs/
          expect(replyTexts(cli).flatMap(unshipped), cli.verdict).toEqual([]);
          const m = ((await mcpServer(reg, { host }).handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: mcpName(t.name), arguments: args, _meta: META } })) as { result: Record<string, unknown> }).result;
          expect([m.structuredContent, m.isError]).toEqual([mcp, api.status === "usage" || api.status === "error"]);
          expect(ajv.validate(replySchema(t.output), m.structuredContent), ajv.errorsText()).toBe(true);
          expect((m.content as { text: string }[])[0]!.text).toBe(render(mcp, { verbose, more: "call again with verbose: true" }));
          expect(await (consoleHandle(reg, host)[t.name] as (a: object) => Promise<Reply>)(args)).toEqual(api);
        } finally {
          rm();
        }
      }, EXAMPLE_MS);
    }
  }
}
