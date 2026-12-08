// The m3a MCP server as this repository's .mcp.json starts it (D150): a launcher that waits for the cloud SessionStart
// hook's install, then runs the CLI's source (`node packages/tools/src/node.ts mcp`) on the same stdin and stdout. On a
// fresh container the hook runs `npm ci` while Claude Code starts the server beside it, so the server's imports were
// not there yet and it died with CONNECTION_CLOSED (D121). Here, in a cloud session (CLAUDE_CODE_REMOTE=true), the
// launcher first waits until node_modules/.m3a-installed holds the hash of this lockfile and these package.json files,
// the hash the hook writes after a clean install (.claude/hooks/session-start.sh): at most WAIT_MS, then it starts the
// server anyway, which says what is missing. Outside a cloud session it starts at once. It never reads stdin, so the
// client's first messages wait in the pipe for the server; stdout is the server's alone, the launcher's notes go to
// stderr.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** The server's entry, from the repository's root: the CLI's source, run with `mcp`. */
export const SERVER = "packages/tools/src/node.ts";
/** The stamp the hook writes after a clean install: the files' hash, a space, then the Node that installed them. */
export const STAMP = "node_modules/.m3a-installed";
/** How long a cloud session's launcher waits for the install (a fresh container's `npm ci` takes about 15 s). */
export const WAIT_MS = 120_000;
const POLL_MS = 250;

/** The hash the hook stamps: SHA-256 over package-lock.json, package.json and each workspace's package.json, each
 *  file's path and a NUL before its bytes, in the hook's order (the same one-liner's, so the two always agree). */
export function installHash(root: string): string {
  const h = createHash("sha256");
  const ws = existsSync(join(root, "packages")) ? readdirSync(join(root, "packages")).sort().map((d) => `packages/${d}/package.json`) : [];
  for (const f of ["package-lock.json", "package.json", ...ws]) if (existsSync(join(root, f))) h.update(`${f}\0`).update(readFileSync(join(root, f)));
  return h.digest("hex");
}

/** Whether node_modules was installed from this lockfile and these package.json files: the stamp's hash is theirs.
 *  The Node it names is left aside, since the server may run under another Node than the hook's. */
export function installed(root: string): boolean {
  const file = join(root, STAMP);
  if (!existsSync(file)) return false;
  return readFileSync(file, "utf8").split(" ")[0] === installHash(root);
}

/** What `ready` needs: whether this is a cloud session, how long to wait, and a sleep (a test's runs no clock). */
export interface Wait {
  remote: boolean;
  waitMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Waits until the install is done (a cloud session alone): resolves to whether it is, and the milliseconds waited. */
export async function ready(root: string, wait: Wait): Promise<{ installed: boolean; waited: number }> {
  if (!wait.remote) return { installed: installed(root), waited: 0 };
  const limit = wait.waitMs ?? WAIT_MS, poll = wait.pollMs ?? POLL_MS;
  const sleep = wait.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let waited = 0;
  while (!installed(root) && waited < limit) {
    await sleep(poll);
    waited += poll;
  }
  return { installed: installed(root), waited };
}

/** Runs the launcher: waits as `ready` does, then the server on this process's stdin and stdout; exits as it does. */
async function main(): Promise<void> {
  const root = resolve(import.meta.dirname, "../..");
  const r = await ready(root, { remote: process.env.CLAUDE_CODE_REMOTE === "true" });
  if (r.waited > 0) {
    const what = r.installed ? `the session's install finished after ${(r.waited / 1000).toFixed(1)} s` : `no install stamped after ${WAIT_MS / 1000} s; starting anyway`;
    process.stderr.write(`m3a mcp: ${what}\n`);
  }
  const child = spawn(process.execPath, [join(root, SERVER), "mcp", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}

if (import.meta.main) await main();
