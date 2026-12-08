// .mcp.json's launcher (tools/session/mcp.ts, D150, WP-F.25): the hash it reads is the one the SessionStart hook stamps
// (the hook run on a scratch project with a stand-in npm, as session-start.test.ts runs it); outside a cloud session it
// starts at once; in one it waits while the hook's marker names a live process (a dead one's ignored), starts at once
// on a stamp that holds the hash, when the marker it saw is gone, after the short grace when the stamp is stale but an
// install is there, after the longer one when nothing is installed, and at its limit; and it runs on a Node without
// import.meta.main when it is the process's entry. Its sleeps are a test's, so no test waits on a clock. The server it
// then runs is .mcp.json's test's (tools/skill/skill.test.ts).
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { alive, GRACE_MS, INSTALL_FILES, installed, installHash, installing, isMain, MARKER, note, QUIET_MS, ready, STAMP, WAIT_MS, type Wait } from "./mcp.ts";

const HOOK = resolve(import.meta.dirname, "../../.claude/hooks/session-start.sh");
const LAUNCHER = resolve(import.meta.dirname, "mcp.ts");
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "m3a-mcp-launch-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ engines: { node: ">=24.2" } }));
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: {} }));
  for (const w of ["b", "a"]) {
    mkdirSync(join(dir, `packages/${w}`), { recursive: true });
    writeFileSync(join(dir, `packages/${w}/package.json`), JSON.stringify({ name: w }));
  }
  const npm = join(dir, "bin/npm");
  writeFileSync(npm, '#!/bin/sh\nif [ "$1" = ci ]; then rm -rf node_modules && mkdir node_modules; fi\nexit 0\n');
  chmodSync(npm, 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Writes the stamp as the hook does: a hash, a space, a Node. */
const stamp = (hash: string, node = "v24.21.0") => {
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  writeFileSync(join(dir, STAMP), `${hash} ${node}\n`);
};
/** Writes the hook's marker holding `pid`, or removes it. */
const marker = (pid: number | null) => {
  mkdirSync(join(dir, ".cache"), { recursive: true });
  if (pid === null) rmSync(join(dir, MARKER), { force: true });
  else writeFileSync(join(dir, MARKER), `${pid}\n`);
};
/** What an install leaves: the two packages and npm's hidden lockfile. */
const install = () => {
  for (const f of INSTALL_FILES) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), "{}");
  }
};
/** A PID no process holds: a child's, once it has exited and been reaped. */
const dead = () => spawnSync(process.execPath, ["-e", ""]).pid;
/** A cloud session's wait whose sleeps run `each` (with the poll's number) instead of a clock. */
const cloud = (each: (poll: number) => void = () => {}, more: Partial<Wait> = {}): Wait => {
  let polls = 0;
  return { remote: true, pollMs: 250, sleep: async () => each(++polls), ...more };
};

describe(".mcp.json's launcher", () => {
  it("reads the hash the SessionStart hook stamps after a clean install, and the hook leaves no marker", () => {
    const r = spawnSync("bash", [HOOK], {
      encoding: "utf8",
      env: { PATH: `${join(dir, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, CLAUDE_CODE_REMOTE: "true", CLAUDE_PROJECT_DIR: dir, CLAUDE_ENV_FILE: join(dir, "env") },
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(readFileSync(join(dir, STAMP), "utf8").split(" ")[0]).toBe(installHash(dir));
    expect([installed(dir), existsSync(join(dir, MARKER))]).toEqual([true, false]);
  });

  it("takes a stamp from another Node, and refuses one from another lockfile or none", () => {
    expect(installed(dir)).toBe(false);
    stamp(installHash(dir), "v22.22.0");
    expect(installed(dir)).toBe(true);
    // a stamp of the hash alone, on its own line, reads as the hook reads it (its first field)
    writeFileSync(join(dir, STAMP), `${installHash(dir)}\n`);
    expect(installed(dir)).toBe(true);
    writeFileSync(join(dir, "packages/a/package.json"), JSON.stringify({ name: "a", version: "1.0.0" }));
    expect(installed(dir)).toBe(false);
  });

  it("reads a marker as the hook's install only when its PID is alive", () => {
    expect(installing(dir)).toBeNull();
    marker(process.pid);
    expect([alive(process.pid), installing(dir)]).toEqual([true, process.pid]);
    const pid = dead();
    marker(pid);
    expect([alive(pid), installing(dir)]).toEqual([false, null]);
    writeFileSync(join(dir, MARKER), "");
    expect(installing(dir)).toBeNull();
  });

  it("starts at once outside a cloud session, whatever the stamp or marker", async () => {
    marker(process.pid);
    const sleeps: number[] = [];
    const r = await ready(dir, { remote: false, sleep: async (ms) => void sleeps.push(ms) });
    expect([r, sleeps]).toEqual([{ why: "local", waited: 0 }, []]);
  });

  it("starts at once in a cloud session whose stamp holds the hash and whose marker is gone or dead", async () => {
    stamp(installHash(dir));
    expect(await ready(dir, cloud())).toEqual({ why: "stamped", waited: 0 });
    marker(dead());
    expect(await ready(dir, cloud())).toEqual({ why: "stamped", waited: 0 });
  });

  it("waits while a live marker holds it, even over a stamp that holds the hash, then starts on the stamp", async () => {
    stamp(installHash(dir));
    marker(process.pid);
    const r = await ready(dir, cloud((n) => {
      if (n === 2) rmSync(join(dir, "node_modules"), { recursive: true }); // npm ci deletes node_modules
      if (n === 20) stamp(installHash(dir));
      if (n === 21) marker(null);
    }));
    expect(r).toEqual({ why: "stamped", waited: 21 * 250, pid: process.pid });
    expect(note(r)).toBe(`m3a mcp: waited 5.3 s for the session's install (pid ${process.pid}) to finish\n`);
  });

  it("on a fresh container, waits for a marker that comes after it starts, and starts when that install ends", async () => {
    const r = await ready(dir, cloud((n) => {
      if (n === 2) marker(process.pid);
      if (n === 30) marker(null); // a failed install: the hook's trap removed the marker, no stamp
    }));
    expect(r).toEqual({ why: "ended", waited: 30 * 250, pid: process.pid });
    expect(note(r)).toMatch(/ended after 7\.5 s without stamping node_modules: starting anyway\n$/);
  });

  it("starts after the short grace when the stamp is stale or missing but an install is there and no marker comes", async () => {
    install();
    expect(await ready(dir, cloud())).toEqual({ why: "stale", waited: GRACE_MS });
    stamp("0".repeat(64));
    const r = await ready(dir, cloud());
    expect(r).toEqual({ why: "stale", waited: GRACE_MS });
    expect(note(r)).toBe(`m3a mcp: ${STAMP} is stale or missing but the packages are installed, and no install started within 3.0 s: starting\n`);
    // the two packages alone are not an install: npm ci links the workspace first and writes its lockfile last
    rmSync(join(dir, "node_modules/.package-lock.json"));
    expect((await ready(dir, cloud())).why).toBe("nothing");
  });

  it("waits for a marker that comes within the grace, over a stale stamp", async () => {
    install();
    stamp("0".repeat(64));
    const r = await ready(dir, cloud((n) => {
      if (n === 8) marker(process.pid);
      if (n === 40) stamp(installHash(dir));
      if (n === 41) marker(null);
    }));
    expect(r).toEqual({ why: "stamped", waited: 41 * 250, pid: process.pid });
  });

  it("starts after the longer grace when nothing is installed and no marker comes (a session whose hook doesn't run)", async () => {
    const r = await ready(dir, cloud());
    expect(r).toEqual({ why: "nothing", waited: QUIET_MS });
    expect(note(r)).toMatch(/^m3a mcp: nothing is installed and no install started within 10\.0 s .*run npm ci, then reconnect with \/mcp\n$/);
    marker(dead());
    expect(await ready(dir, cloud())).toEqual({ why: "nothing", waited: QUIET_MS });
  });

  it("gives up at its limit while a live marker stays", async () => {
    marker(process.pid);
    expect(await ready(dir, cloud(() => {}, { waitMs: 1_000 }))).toEqual({ why: "limit", waited: 1_000, pid: process.pid });
    expect((await ready(dir, cloud(() => {}, { quietMs: WAIT_MS + 1_000 }))).waited).toBe(WAIT_MS);
  });

  it("runs as the process's entry on a Node without import.meta.main, and never when imported", () => {
    const url = pathToFileURL(LAUNCHER).href;
    expect([isMain(true, url, undefined), isMain(false, url, LAUNCHER)]).toEqual([true, false]);
    expect([isMain(undefined, url, LAUNCHER), isMain(undefined, url, HOOK), isMain(undefined, url, undefined)]).toEqual([true, false, false]);
  });
});
