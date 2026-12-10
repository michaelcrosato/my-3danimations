#!/usr/bin/env node
// @m3a/tools/node: the tools' Node entry (PLAN.md §5.1), with src/node/ the only modules here that import Node
// built-ins, and the `m3a` bin. It supplies the Node host: files read (as text, or a character's bytes, a file past
// io's size limit for either refused before it is read, one that isn't there with what to give instead) under the
// working directory and written only under its write roots
// (workshop/, .m3a/, imports/, check-output/: never library/), atomically, a link out of either refused
// (./node/files.ts); the library at game.json's tiers; images written as PNG under check-output/<tool>/ by the same
// rules, as are report.json and the request records. It runs the CLI on process.argv, and serves MCP over stdio with
// `m3a mcp`: one JSON-RPC message per line each way, nothing else on stdout, and an exit when stdin ends. Both keep an
// edit's request_id results in .m3a/requests/, so a retry in another process applies once. `m3a review` gets its intake
// store (the hosted one as the owner, or the local one under .cache/intake/) and the checkout's writer from
// ./node/intake.ts (WP-8.2a); a source's clips that may not enter the intake are written under library/local/ by
// ./node/local-lane.ts (WP-9.2). A Node too old to start the bin says so and exits 1 (./node/engine.ts, WP-F.1).
import { readFileSync, statSync, unlinkSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { LIMITS } from "@m3a/io";
import { png } from "@m3a/sensors/node";
import { runCli } from "./cli.ts";
import { commandLine, shell } from "./registry/command.ts";
import { mcpServer, type McpServer } from "./mcp.ts";
import { engineCheck, isEntry } from "./node/engine.ts";
import { errno, lockFile, shown, under, writable, writeAtomic } from "./node/files.ts";
import { nodeContributor, nodeReviewHost } from "./node/intake.ts";
import { libraryAccess } from "./node/library.ts";
import { fileStore } from "./node/store.ts";
import { Registry, ToolError, type Host, type Tool } from "./registry/registry.ts";
import { quote } from "./registry/schema.ts";
import { TOOLS } from "./tools/index.ts";

/** The local intake store's record files under .cache/intake/ (INTAKE_DIR), for a contributor's `intake.localStore`
 *  (the files `m3a library submit` writes; B8's grader reads them). */
export { INTAKE_DIR, intakeFiles } from "./node/intake.ts";

/** The local lane on disk, for `sourcing.deliver`: library/local/'s sets, written atomically under its lock, no link
 *  leading out (WP-9.2). */
export { localLane } from "./node/local-lane.ts";

/** What a refusal of a file that isn't there says next: for one under check-output/<tool>/, the tool that writes it
 *  (the call itself when it is the file another tool's first example reads); else what to give in its place. Never the
 *  tool's help, whose example may be the call that named the file. */
function absent(path: string): string {
  const p = path.replace(/^(\.\/)+/, ""), dir = /^check-output\/([^/]+)\//.exec(p)?.[1], by = TOOLS.find((t) => t.name === dir);
  if (by) {
    // the file another tool's first example reads is the one this tool's first example writes (help chains the two)
    const read = TOOLS.some((t) => Object.values(t.examples[0]!.args).flat().includes(p));
    if (read) return `\`${shell(commandLine(by, by.examples[0]!.args))}\` writes it from the example's input; your own input in its place writes yours`;
    return `\`${by.name}\` writes the files under check-output/${by.name}/: run it first on what makes this one (\`help ${by.name}\` lists its arguments)`;
  }
  // a character or a motion file has no JSON text to give in its place; a character may be a generated one
  if (/\.(glb|gltf|vrm|vrma|bvh|fbx)$/i.test(path)) return "give a file the working directory holds; a character may also be tiny or a generated one (gen-7), which need none";
  return "give a file the working directory holds, or what it holds: a recipe, graph, script or clip as its JSON text";
}

/** The Node host, relative to `cwd`: files read as text (a missing one null to tryRead) or bytes, files written
 *  atomically and removed under the write roots, the library at game.json's tiers, and images written as PNG; a file
 *  that isn't there is refused with what to give instead (absent). */
export function nodeHost(cwd: string = process.cwd()): Host {
  const base = resolve(cwd), toRead = "give a file under the working directory";
  const put = (path: string, data: string | Uint8Array) => {
    const p = writable(base, path);
    try {
      writeAtomic(p, data);
    } catch (err) {
      throw new ToolError("E_WRITE", `can't write ${shown(path)} (${errno(err)})`);
    }
    return relative(base, p).split(sep).join("/");
  };
  // a file under the working directory read as `how` reads it: null for a missing one when `missing` allows it
  const read = <T>(path: string, missing: boolean, how: (p: string) => T): T | null => {
    const p = under(base, path, toRead);
    try {
      return how(p);
    } catch (err) {
      if (err instanceof ToolError) throw err;
      const gone = errno(err) === "ENOENT" || errno(err) === "ENOTDIR";
      if (missing && gone) return null;
      throw new ToolError("E_PATH", `can't read ${shown(path)} (${errno(err)}); paths are relative to the working directory`, true, gone ? { next: absent(path) } : {});
    }
  };
  // a file's text, refused unread (E_LIMIT, as io would refuse it read) past the most io takes as text: read whole, a
  // 300 MB file would be decoded before io refused it, and one past V8's longest string would read as unreadable
  const text = (p: string, path: string) => {
    const n = statSync(p).size;
    if (n > LIMITS.text) throw new ToolError("E_LIMIT", `${shown(path)}: ${n} bytes, over the ${LIMITS.text}-byte limit for a text file`);
    return readFileSync(p, "utf8");
  };
  // a file's bytes, refused unread (E_LIMIT, as io would refuse them read) past the most io takes in one file
  const bytes = (p: string, path: string) => {
    const n = statSync(p).size;
    if (n > LIMITS.file) throw new ToolError("E_LIMIT", `${shown(path)}: ${n} bytes, over the ${LIMITS.file}-byte limit`);
    return new Uint8Array(readFileSync(p));
  };
  return {
    read: async (path) => read(path, false, (p) => text(p, path))!,
    tryRead: async (path) => read(path, true, (p) => text(p, path)),
    bytes: async (path) => read(path, false, (p) => bytes(p, path))!,
    write: put,
    remove(path) {
      const p = writable(base, path);
      try {
        unlinkSync(p);
      } catch (err) {
        if (errno(err) !== "ENOENT") throw new ToolError("E_WRITE", `can't remove ${shown(path)} (${errno(err)})`);
      }
    },
    library: (tiers) => libraryAccess(base, tiers),
    lock: (path) => lockFile(base, path), // an edit's, across m3a processes (./node/files.ts)
    // m3a review's store (the hosted one with M3A_INTAKE_URL and M3A_INTAKE_OWNER_TOKEN, else the local one under
    // .cache/intake/) and the checkout (./node/intake.ts)
    intake: () => nodeReviewHost(base),
    contributor: () => nodeContributor(base), // m3a library's: the local store as M3A_CONTRIBUTOR, or a contributor key
    image(tool, name, img) {
      const bytes = png(img);
      return { path: put(`check-output/${tool}/${name}.png`, bytes), png: bytes };
    },
  };
}

/** Serves MCP over a line stream (stdin and stdout by default) until the input ends, one message at a time. */
export async function serveStdio(server: McpServer, input: Readable = process.stdin, output: Writable = process.stdout): Promise<void> {
  const send = (m: unknown) => output.write(`${JSON.stringify(m)}\n`);
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: each line is one JSON-RPC message" } });
      continue;
    }
    const res = await server.handle(msg);
    if (res) send(res);
  }
}

/** The m3a command: `m3a mcp` serves MCP over stdio; anything else is the CLI. Resolves to the exit code. Its registry
 *  holds `tools` (the m3a tools) with their request_id results kept in `cwd`'s .m3a/requests/; report.json is written
 *  as a tool's files are. */
export async function main(argv: readonly string[], tools: readonly Tool[] = TOOLS, cwd: string = process.cwd()): Promise<number> {
  const host = nodeHost(cwd), registry = new Registry(tools, fileStore(cwd));
  if (argv[0] !== "mcp") return runCli(registry, argv, { print: (t) => process.stdout.write(t), write: (p, t) => void host.write!(p, t), host });
  if (argv.length > 1) {
    process.stdout.write(`m3a mcp: usage error: it takes no arguments, not ${quote(argv.slice(1).join(" "))}\nnext: have the MCP client run "m3a mcp" (stdio)\n`);
    return 2;
  }
  await serveStdio(mcpServer(registry, { host }));
  return 0;
}

// A Node without import.meta.main (before 22.18 and 24.2) is told so on stderr and exits 1, rather than doing nothing
// (./node/engine.ts, D121).
const isMain = (import.meta as { main?: boolean }).main;
const engine = engineCheck(process.versions.node, isMain, isMain === undefined && isEntry(import.meta.url, process.argv[1]));
if (engine.message) process.stderr.write(engine.message);
if (engine.exitCode !== undefined) process.exitCode = engine.exitCode;
if (engine.run) process.exitCode = await main(process.argv.slice(2));
