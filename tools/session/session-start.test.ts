// The cloud SessionStart hook's install step (.claude/hooks/session-start.sh, WP-F.1, D121): `npm ci` deletes
// node_modules before it installs, and the hook runs again on every resume, /clear and /compact while the m3a MCP
// server starts beside it, so it installs only when node_modules wasn't installed from this package-lock.json (its
// package.json files too, which npm ci holds the lockfile to), whatever Node stamped it, as the launcher reads it
// (D154). Run on a scratch project with a stand-in npm that logs its calls: a first run installs and stamps; a second
// skips, another Node's stamp too; a changed lockfile or package.json or no node_modules install again; a failed
// install leaves no stamp. While `npm ci` runs, the marker the
// MCP server's launcher waits on (.cache/m3a-installing, WP-F.25) holds the hook's PID; it is gone after, a failed
// install's too.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOK = resolve(import.meta.dirname, "../../.claude/hooks/session-start.sh");
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "m3a-session-start-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ engines: { node: ">=24.2" } }));
  writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: {} }));
  mkdirSync(join(dir, "packages/a"), { recursive: true });
  writeFileSync(join(dir, "packages/a/package.json"), JSON.stringify({ name: "a" }));
  // npm ci as npm does it: node_modules deleted, then made again (or a failure when NPM_FAIL is set); it logs the
  // marker it finds and its parent's PID, the hook's
  const npm = join(dir, "bin/npm");
  writeFileSync(npm, '#!/bin/sh\necho "$*" >> "$NPM_LOG"\nif [ "$1" = ci ]; then\n  echo "marker $(cat .cache/m3a-installing 2>/dev/null || echo none) parent $PPID" >> "$NPM_LOG"\n  [ -n "$NPM_FAIL" ] && exit 1\n  rm -rf node_modules && mkdir node_modules\nfi\nexit 0\n');
  chmodSync(npm, 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the hook in the scratch project; resolves to its exit status, its output and the npm commands it ran. */
function hook(env: Record<string, string> = {}): { status: number | null; out: string; npm: string[] } {
  const log = join(dir, "npm.log");
  rmSync(log, { force: true });
  const r = spawnSync("bash", [HOOK], {
    encoding: "utf8",
    env: { PATH: `${join(dir, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, CLAUDE_CODE_REMOTE: "true", CLAUDE_PROJECT_DIR: dir, CLAUDE_ENV_FILE: join(dir, "env"), NPM_LOG: log, ...env },
  });
  return { status: r.status, out: r.stdout + r.stderr, npm: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [] };
}

const installs = (npm: string[]) => npm.filter((c) => c.startsWith("ci ")).length;

describe("the SessionStart hook's install", () => {
  it("installs on a first run and stamps the lockfile's hash and the Node", () => {
    const r = hook();
    expect(r.status, r.out).toBe(0);
    expect(installs(r.npm)).toBe(1);
    expect(readFileSync(join(dir, "node_modules/.m3a-installed"), "utf8")).toMatch(new RegExp(`^[0-9a-f]{64} ${process.version.replace(/\./g, "\\.")}\\n$`));
  });

  it("skips npm ci when node_modules was installed from this lockfile, and still fetches the fixtures", () => {
    hook();
    const r = hook();
    expect(r.status, r.out).toBe(0);
    expect(installs(r.npm)).toBe(0);
    expect(r.out).toContain("npm ci skipped");
    expect(r.npm.some((c) => c.includes("fixtures -- fetch"))).toBe(true);
  });

  it("installs again when the lockfile or a package.json changed or node_modules is gone, not for another Node's stamp", () => {
    hook();
    writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {} } }));
    expect(installs(hook().npm)).toBe(1);
    // a dependency a workspace gained that the lockfile lacks: npm ci, not the stamp, says so
    writeFileSync(join(dir, "packages/a/package.json"), JSON.stringify({ name: "a", dependencies: { b: "1.0.0" } }));
    expect(installs(hook().npm)).toBe(1);
    expect(installs(hook().npm)).toBe(0);
    const stamp = join(dir, "node_modules/.m3a-installed");
    // the launcher reads the hash alone (Claude Code may start it under another Node), and nothing here builds per Node
    writeFileSync(stamp, readFileSync(stamp, "utf8").replace(/ v\S+/, " v22.22.0"));
    const other = hook();
    expect([installs(other.npm), other.out.includes("(v22.22.0 stamped it): npm ci skipped")]).toEqual([0, true]);
    rmSync(join(dir, "node_modules"), { recursive: true });
    expect(installs(hook().npm)).toBe(1);
  });

  it("fails on a failed install and leaves no stamp, so the next run installs", () => {
    const r = hook({ NPM_FAIL: "1" });
    expect(r.status).not.toBe(0);
    expect(existsSync(join(dir, "node_modules/.m3a-installed"))).toBe(false);
    expect(installs(hook().npm)).toBe(1);
  });

  it("holds its PID in the launcher's marker while npm ci runs, and removes it after, a failed install's too", () => {
    const markers = (npm: string[]) => npm.filter((c) => c.startsWith("marker ")).map((c) => /^marker (\S+) parent (\d+)$/.exec(c)!.slice(1));
    for (const env of [{}, { NPM_FAIL: "1" }] as Record<string, string>[]) {
      rmSync(join(dir, "node_modules"), { recursive: true, force: true });
      const r = hook(env), seen = markers(r.npm);
      expect(seen, r.out).toHaveLength(1);
      // the marker npm ci found holds the PID of the process that ran it: the hook's
      expect(seen[0]![0]).toMatch(/^\d+$/);
      expect(seen[0]![0]).toBe(seen[0]![1]);
      expect(existsSync(join(dir, ".cache/m3a-installing")), r.out).toBe(false);
    }
    // a run that skips npm ci writes none
    hook();
    const r = hook();
    expect([installs(r.npm), markers(r.npm), existsSync(join(dir, ".cache/m3a-installing"))]).toEqual([0, [], false]);
  });
});
