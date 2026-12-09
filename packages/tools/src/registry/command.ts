// The m3a command's grammar and each surface's way of writing a call (PLAN.md §5.6). A call is written as the m3a
// command takes it: the tool, its positionals in order, then `--<parameter> <value>` (commandLine, parseCall; a flag
// also spelt with "-"), and split back into words as a POSIX shell splits a line, a placeholder in angle brackets
// (`<the clip's JSON>`) kept whole as the caller's to fill (words). The tools write each call a reply names that way, in
// backticks (tools/common.ts call), and the registry rewrites each one for the surface the reply goes to (inForm): the
// CLI keeps it; MCP writes its MCP tool's name and its arguments as JSON (`recipe_compile {"recipe":"slash.json"}`), and
// the API the registry's name and the same arguments (`recipe.compile {"recipe":"slash.json"}`, tools.call's two
// arguments). A flag alone (`--if_revision 3f2a`), an argument to set on the call just made, becomes that argument
// (`if_revision: "3f2a"`); a tool named alone, its name; `help` and `help <tool>`, where that surface lists the tools and
// a tool's arguments (MCP's tools/list and inputSchema, the API's tools.list() and tools.get(name).schema). The reply's
// prose is rewritten (verdict, lines, error message, next); its data is the tool's own, as the tool wrote it.
import type { Reply } from "./reply.ts";
import { didYouMean, quote, type Schema } from "./schema.ts";
import type { Tool, ToolDef } from "./registry.ts";

/** The forms a reply's calls are written in: the m3a command's (the CLI's, the one the tools write), MCP's and the
 *  API's (tools.call, the console handle, m3a.js's tools). */
export type Form = "cli" | "mcp" | "api";

/** A tool's MCP name: its registry name with "_" for "." (clients such as the Claude API take only [a-zA-Z0-9_-]). */
export const mcpName = (name: string): string => name.replace(/\./g, "_");

/** The flag that sets a parameter on the command line: `--` and its name, "_" written "-" (the CLI takes either). */
export const flag = (param: string): string => `--${param.replace(/_/g, "-")}`;

/** A word as a POSIX shell reads it back: as it is when the shell leaves it whole, else single-quoted. */
export const shellWord = (a: string): string => (/^[\w./:=@,+-]*$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`);

/** An argv as a shell line, each value quoted only where it needs it (`--text='{"a":1}'`). */
export const shell = (argv: readonly string[]): string => argv.map((a) => a.replace(/^(--[\w-]+=)?(.*)$/s, (_, f: string | undefined, v: string) => (f ?? "") + shellWord(v))).join(" ");

/** The parameter `name` stands for on `t` when it is no parameter but another command's name for one (`aka`), else
 *  undefined. */
export function akaOf(t: ToolDef, name: string): string | undefined {
  return t.aka && Object.hasOwn(t.aka, name) && !Object.hasOwn(t.params.properties ?? {}, name) ? t.aka[name] : undefined;
}

/** The argv that makes a call: positionals first (strings and numbers), then `--flag=value` for the rest. */
export function commandLine(tool: Tool, args: Record<string, unknown>): string[] {
  const out = [tool.name], rest = { ...args };
  for (const p of tool.positionals ?? []) {
    const v = rest[p];
    if (!(typeof v === "number" || (typeof v === "string" && !v.startsWith("-")))) break;
    out.push(String(v));
    delete rest[p];
  }
  for (const [k, v] of Object.entries(rest)) out.push(v === true ? flag(k) : `${flag(k)}=${typeof v === "string" ? v : JSON.stringify(v)}`);
  return out;
}

/** A command-line value as its parameter's schema types it: a number, a boolean, JSON for an object or an array (an
 *  array also as comma-separated items); kept as given when it is none of these. */
function coerce(v: string, s: Schema = {}): unknown {
  if (s.type === "number" || s.type === "integer") return v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : v;
  if (s.type === "boolean") return v === "true" ? true : v === "false" ? false : v;
  if (s.type !== "object" && s.type !== "array") return v;
  let j: unknown;
  try {
    j = JSON.parse(v);
  } catch {
    j = undefined;
  }
  if (s.type === "array") return Array.isArray(j) ? j : v.split(",").map((x) => coerce(x, s.items));
  return j ?? v;
}

/** Parses a tool's arguments from argv (without --json); returns them, or the usage error's message. */
export function parseCall(tool: Tool, argv: readonly string[]): Record<string, unknown> | string {
  const props = tool.schema.properties ?? {}, args: Record<string, unknown> = {}, pos = [...(tool.positionals ?? [])];
  const flags = [...Object.keys(props).map(flag), "--json", "--help"], takes = `(${tool.name} takes ${flags.join(" ")})`;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    let name: string, v: unknown;
    if (/^-[^-\d.]/.test(a)) return `unknown flag ${quote(a)}: flags take two dashes${didYouMean(`-${a}`, flags)} ${takes}`;
    if (!a.startsWith("--")) {
      const p = pos.shift();
      if (p === undefined) return `${quote(a)} is one argument too many: ${tool.name} takes ${tool.positionals?.length ? `${tool.positionals.join(", ")} by position` : "flags only"} ${takes}`;
      [name, v] = [p, coerce(a, props[p])];
    } else {
      const eq = a.indexOf("="), raw = eq < 0 ? a : a.slice(0, eq);
      name = raw.slice(2).replace(/-/g, "_");
      const s = Object.hasOwn(props, name) ? props[name] : undefined;
      if (raw === "--json" || raw === "--help") return `${raw} takes no value; write ${raw} alone`;
      // another command's spelling of a parameter (npm run sim's --input is graph.sim's --script) names the parameter
      const aka = akaOf(tool, name);
      if (!s) return `unknown flag ${quote(raw)}${aka ? `; did you mean "${flag(aka)}"? (${tool.name} calls it ${flag(aka)})` : didYouMean(raw, flags)} ${takes}`;
      let value = eq < 0 ? undefined : a.slice(eq + 1);
      if (value === undefined && s.type !== "boolean" && !argv[i + 1]?.startsWith("--")) value = argv[++i];
      if (value === undefined && s.type !== "boolean") return `${raw} needs a value${s.description ? `: ${s.description}` : ""} (one starting with "--" is written ${raw}=<value>)`;
      v = value === undefined ? true : coerce(value, s);
    }
    const was = args[name], both = Array.isArray(was) && Array.isArray(v);
    if (Object.hasOwn(args, name) && !both) return `${flag(name)} is given twice; give it once (only an array flag repeats)`;
    args[name] = both ? [...(was as unknown[]), ...(v as unknown[])] : v;
  }
  return args;
}

/** A command line's words as a POSIX shell splits them: '...' kept whole, "..." with its \\ escapes, \ escaping outside
 *  quotes; a placeholder in angle brackets outside quotes kept whole, its spaces and apostrophes too (`<the clip's
 *  JSON>`, the caller's to fill). Null for a quote left open, a line a shell would refuse. */
export function words(line: string): string[] | null {
  const out: string[] = [];
  let w: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!, held = ch === "<" ? /^<[^<>\n]*>/.exec(line.slice(i))?.[0] : undefined;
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
      if (end < 0) return null;
      w += line.slice(i + 1, end);
      i = end;
    } else if (ch === '"') {
      for (i++; line[i] !== '"'; i++) {
        if (i >= line.length) return null;
        w += line[i] === "\\" && /["\\$`]/.test(line[i + 1] ?? "") ? line[++i] : line[i];
      }
    } else w += ch === "\\" && i + 1 < line.length ? line[++i] : ch;
  }
  if (w !== null) out.push(w);
  return out;
}

/** How inForm finds a tool by a name a call gives (a registry's get: its name, or its MCP spelling). */
export type ToolLookup = (name: string) => Tool | undefined;

/** One call a reply names in backticks (`span`, the text between them), as `form` writes it, backticks included: a
 *  tool's call, a flag alone (an argument to set on `made`, the call just made), a tool named alone, or help with or
 *  without a tool. Null when it is the CLI's form, or none of these (kept as written). */
export function callIn(span: string, form: Form, get: ToolLookup, made?: Tool): string | null {
  const said = form === "cli" ? null : words(span), ws = said?.[0] === "npx" && said[1] === "m3a" ? said.slice(2) : said?.[0] === "m3a" ? said.slice(1) : said;
  if (!ws?.length) return null;
  const name = (t: Tool) => (form === "mcp" ? mcpName(t.name) : t.name), json = JSON.stringify;
  if (ws[0] === "help" && ws.length <= 2) {
    const t = ws[1] === undefined ? undefined : get(ws[1]);
    if (ws[1] !== undefined && !t) return null;
    if (form === "mcp") return t ? `\`${name(t)}\`'s inputSchema` : "`tools/list`";
    return t ? `\`tools.get(${json(t.name)}).schema\`` : "`tools.list()`";
  }
  if (ws[0]!.startsWith("--")) {
    const args = made ? parseCall(made, ws) : "no call was made";
    return typeof args === "string" ? null : `\`${Object.entries(args).map(([k, v]) => `${k}: ${json(v)}`).join(", ")}\``;
  }
  const t = get(ws[0]!);
  if (!t) return null;
  if (ws.length === 1) return `\`${name(t)}\``;
  const args = parseCall(t, ws.slice(1));
  return typeof args === "string" ? null : `\`${name(t)} ${json(args)}\``;
}

/** Text with each call it names in backticks written in `form` (callIn); as it is in the CLI's. `made` is the tool the
 *  reply is from, whose call a flag alone is set on. */
export function textIn(text: string, form: Form, get: ToolLookup, made?: Tool): string {
  return form === "cli" || !text.includes("`") ? text : text.replace(/`([^`\n]+)`/g, (whole, span: string) => callIn(span, form, get, made) ?? whole);
}

/** A reply as the surface of `form` gives it: its verdict, lines, error message and next with each call they name in
 *  that form (textIn); the reply itself in the CLI's form, which the tools write. Its data is the tool's own. */
export function inForm(r: Reply, form: Form, get: ToolLookup): Reply {
  if (form === "cli") return r;
  const made = get(r.tool), say = (text: string) => textIn(text, form, get, made);
  return { ...r, verdict: say(r.verdict), lines: r.lines.map(say), error: r.error && { ...r.error, message: say(r.error.message) }, next: say(r.next) };
}
