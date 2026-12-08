// .mcp.json's launcher (tools/session/mcp.ts, D150): the hash it reads is the one the SessionStart hook stamps (the hook
// run on a scratch project with a stand-in npm, as session-start.test.ts runs it); outside a cloud session it starts at
// once; in one it waits until the stamp holds this lockfile's hash, a stale stamp or none kept waiting, and gives up at
// its limit. Its sleeps are a test's, so no test waits on a clock. The server it then runs is .mcp.json's test's
// (tools/skill/skill.test.ts).
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installed, installHash, ready, STAMP } from "./mcp.ts";

const HOOK = resolve(import.meta.dirname, "../../.claude/hooks/session-start.sh");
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

describe(".mcp.json's launcher", () => {
  it("reads the hash the SessionStart hook stamps after a clean install", () => {
    const r = spawnSync("bash", [HOOK], {
      encoding: "utf8",
      env: { PATH: `${join(dir, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, CLAUDE_CODE_REMOTE: "true", CLAUDE_PROJECT_DIR: dir, CLAUDE_ENV_FILE: join(dir, "env") },
    });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(readFileSync(join(dir, STAMP), "utf8").split(" ")[0]).toBe(installHash(dir));
    expect(installed(dir)).toBe(true);
  });

  it("takes a stamp from another Node, and refuses one from another lockfile or none", () => {
    expect(installed(dir)).toBe(false);
    stamp(installHash(dir), "v22.22.0");
    expect(installed(dir)).toBe(true);
    writeFileSync(join(dir, "packages/a/package.json"), JSON.stringify({ name: "a", version: "1.0.0" }));
    expect(installed(dir)).toBe(false);
  });

  it("starts at once outside a cloud session, whatever the stamp", async () => {
    const sleeps: number[] = [];
    const r = await ready(dir, { remote: false, sleep: async (ms) => void sleeps.push(ms) });
    expect([r, sleeps]).toEqual([{ installed: false, waited: 0 }, []]);
  });

  it("in a cloud session, waits until the stamp holds this lockfile's hash", async () => {
    stamp("0".repeat(64));
    let polls = 0;
    const r = await ready(dir, {
      remote: true, pollMs: 100,
      sleep: async () => {
        if (++polls === 3) stamp(installHash(dir));
      },
    });
    expect(r).toEqual({ installed: true, waited: 300 });
  });

  it("starts at once in a cloud session whose install is done, and gives up at its limit when none comes", async () => {
    stamp(installHash(dir));
    expect(await ready(dir, { remote: true, sleep: async () => {} })).toEqual({ installed: true, waited: 0 });
    rmSync(join(dir, "node_modules"), { recursive: true });
    expect(await ready(dir, { remote: true, waitMs: 1_000, pollMs: 250, sleep: async () => {} })).toEqual({ installed: false, waited: 1_000 });
  });
});
