// The m3a MCP server as this repository's .mcp.json starts it (D150, WP-F.25): a launcher that waits for the cloud
// SessionStart hook's install, then runs the CLI's source (`node packages/tools/src/node.ts mcp`) on the same stdin and
// stdout. On a fresh container the hook runs `npm ci` while Claude Code starts the server beside it, so the server's
// imports were not there yet and it died with CONNECTION_CLOSED (D121). In a cloud session (CLAUDE_CODE_REMOTE=true)
// the launcher reads three things each poll: the hook's marker (.cache/m3a-installing, the hook's PID, written right
// before `npm ci` and removed after the stamp), the stamp (node_modules/.m3a-installed, the hash of this lockfile and
// these package.json files), and whether an install is there at all (@m3a/tools, @m3a/core and npm's hidden lockfile,
// which npm writes last). It waits while the marker names a live process; starts at once when the stamp holds the hash;
// starts when a marker it saw is gone (the install ended, stamped or not); starts after GRACE_MS when the stamp is stale
// or missing but an install is there (a package.json changed since, as a version bump does) and no marker came; after
// QUIET_MS when nothing is installed and no marker came (a session whose hook doesn't run), so the server says what is
// missing; and after WAIT_MS whatever happens. Outside a cloud session it starts at once. It never reads stdin, so the
// client's first messages wait in the pipe for the server; stdout is the server's alone, the launcher's one line on why
// it waited goes to stderr. It imports nothing from node_modules, which may not be there yet.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isEntry } from "../../packages/tools/src/node/engine.ts";

/** The server's entry, from the repository's root: the CLI's source, run with `mcp`. */
export const SERVER = "packages/tools/src/node.ts";
/** The stamp the hook writes after a clean install: the files' hash, a space, then the Node that installed them. */
export const STAMP = "node_modules/.m3a-installed";
/** The marker the hook writes, holding its PID, while its `npm ci` runs (outside node_modules, which npm ci deletes). */
export const MARKER = ".cache/m3a-installing";
/** What an install leaves: the two packages the server imports first and npm's hidden lockfile, written at the end of
 *  an install (the workspace's links come within a second of `npm ci`'s start, long before the rest). */
export const INSTALL_FILES = ["node_modules/@m3a/tools/package.json", "node_modules/@m3a/core/package.json", "node_modules/.package-lock.json"];
/** How long a cloud session's launcher waits at most (a fresh container's `npm ci` takes about 7 to 15 s). */
export const WAIT_MS = 120_000;
/** How long it waits for the hook's marker when the stamp is stale or missing but an install is there. */
export const GRACE_MS = 3_000;
/** How long it waits for the hook's marker when nothing is installed. */
export const QUIET_MS = 10_000;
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
 *  The Node it names is left aside, as the hook leaves it (D154): Claude Code may start the server on another Node. */
export function installed(root: string): boolean {
  const file = join(root, STAMP);
  if (!existsSync(file)) return false;
  return readFileSync(file, "utf8").trim().split(/\s+/)[0] === installHash(root);
}

/** Whether a process with this PID is alive: signal 0 checks without sending (EPERM: alive, another user's). */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The PID of the hook whose install is running now: the marker's, when it names a live process; else null (no marker,
 *  one that holds no PID, or one a killed hook left). */
export function installing(root: string): number | null {
  const file = join(root, MARKER);
  if (!existsSync(file)) return null;
  const pid = Number(readFileSync(file, "utf8").trim());
  return Number.isInteger(pid) && pid > 0 && alive(pid) ? pid : null;
}

/** Why the launcher started the server: `local` outside a cloud session; `stamped` the stamp holds the hash; `ended` the
 *  marker it saw is gone with no stamp; `stale` an install is there under a stale or missing stamp; `nothing` nothing
 *  is installed; `limit` WAIT_MS passed. */
export type Why = "local" | "stamped" | "ended" | "stale" | "nothing" | "limit";

/** What `ready` needs: whether this is a cloud session, its waits, and a sleep (a test's runs no clock). */
export interface Wait {
  remote: boolean;
  waitMs?: number;
  graceMs?: number;
  quietMs?: number;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Waits until the server may start (a cloud session alone): resolves to why, the milliseconds waited, and the PID of
 *  the hook's install it saw running, if any. */
export async function ready(root: string, wait: Wait): Promise<{ why: Why; waited: number; pid?: number }> {
  if (!wait.remote) return { why: "local", waited: 0 };
  const limit = wait.waitMs ?? WAIT_MS, grace = wait.graceMs ?? GRACE_MS, quiet = wait.quietMs ?? QUIET_MS, poll = wait.pollMs ?? POLL_MS;
  const sleep = wait.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let waited = 0, seen: number | undefined;
  const at = (why: Why) => ({ why, waited, ...(seen === undefined ? {} : { pid: seen }) });
  for (;;) {
    const pid = installing(root);
    if (pid !== null) seen = pid;
    else if (installed(root)) return at("stamped");
    else if (seen !== undefined) return at("ended");
    else if (INSTALL_FILES.every((f) => existsSync(join(root, f)))) {
      if (waited >= grace) return at("stale");
    } else if (waited >= quiet) return at("nothing");
    if (waited >= limit) return at("limit");
    await sleep(poll);
    waited += poll;
  }
}

/** The launcher's one stderr line on why it waited, or null when it didn't. */
export function note(r: { why: Why; waited: number; pid?: number }): string | null {
  if (r.waited === 0) return null;
  const s = `${(r.waited / 1000).toFixed(1)} s`, by = r.pid === undefined ? "" : ` (pid ${r.pid})`;
  const why: Record<Why, string> = {
    local: "",
    stamped: r.pid === undefined ? `node_modules was stamped after ${s}` : `waited ${s} for the session's install${by} to finish`,
    ended: `the session's install${by} ended after ${s} without stamping node_modules: starting anyway`,
    stale: `${STAMP} is stale or missing but the packages are installed, and no install started within ${s}: starting`,
    nothing: `nothing is installed and no install started within ${s} (no SessionStart hook ran?): starting anyway; run npm ci, then reconnect with /mcp`,
    limit: `the install${by} didn't finish within ${s}: starting anyway`,
  };
  return `m3a mcp: ${why[r.why]}\n`;
}

/** Whether this module is the process's entry: `import.meta.main` where Node has it; where it doesn't (23.6 to 24.1
 *  strip types without it), whether process.argv[1] is this file by real path, so such a Node starts the server (whose
 *  own check then says why it can't run) instead of exiting 0 with nothing said. An import runs nothing. */
export function isMain(main: boolean | undefined, url: string, argv1: string | undefined): boolean {
  return main ?? isEntry(url, argv1);
}

/** Runs the launcher: waits as `ready` does, then the server on this process's stdin and stdout; exits as it does. */
async function launch(): Promise<void> {
  const root = resolve(import.meta.dirname, "../..");
  const line = note(await ready(root, { remote: process.env.CLAUDE_CODE_REMOTE === "true" }));
  if (line) process.stderr.write(line);
  const child = spawn(process.execPath, [join(root, SERVER), "mcp", ...process.argv.slice(2)], { cwd: root, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}

if (isMain((import.meta as { main?: boolean }).main, import.meta.url, process.argv[1])) await launch();
