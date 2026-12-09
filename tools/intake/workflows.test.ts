// The intake's workflows (PLAN.md WP-9.1a): intake.yml runs the checker every 15 minutes and on demand, then the adopt
// bot, and with no hosted store linked (M3A_INTAKE_URL or M3A_INTAKE_CHECKER_TOKEN unset, D156) does nothing and says
// so: its first step, run here with each unset, and every other step conditioned on it. The checker's token reaches
// only the steps that use it, the checkout keeps no token, the install runs no package's scripts, and the workflow's
// token reaches only the adopt bot. intake-deploy.yml deploys the intake Worker by manual dispatch alone, migrations
// first, with a pinned wrangler, its Cloudflare secrets on those two steps alone, after refusing a wrangler.jsonc whose
// vars or database id aren't committed filled in (run here on the committed file with those emptied, refused, and
// filled in, whatever it holds, and on the JSONC wrangler reads: comments, trailing commas, a BOM, CRLF or CR line
// ends, an id in capitals; a file that doesn't parse, a comma that follows no value too, is refused with an ::error::
// line, not a stack; T1's own reader of the file, readJsonc, reads each case as the guard does).
// library-gates.yml runs every set's license check, then `npm run gate -- library-pr`, on every pull request that
// touches library/sets/. ci.yml's intake-contract job, by manual dispatch alone, runs the contract suite against O8's
// deployed Worker, its secret on that step; its gate job fetches the held-out rigs as T1 and T2 do, each dispatched gate has a
// concurrency group of its own, and the dispatch input names the gates that run there (none that runs benchmark agents);
// its rates job sweeps the rates in full beside T2 on every pull request, neither waiting on the other, no step of it
// skipped or let fail (D126); its T1 runs as two jobs side by side, each half of T1's files, T0 in the first (D148);
// the jobs that install Playwright's browser run on ubuntu-24.04, and T1, T2 and a gate fetch the pins first (D155).
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readJsonc, replaceOutsideComments } from "../../packages/tools/test/intake-d1.ts";
import { ROOT } from "../run/cli.ts";
import { GATES } from "../run/gate.ts";

const workflow = (name: string) => readFileSync(join(ROOT, ".github/workflows", name), "utf8");
/** A workflow's steps, each its own text, from `steps:` on. */
const steps = (text: string) => text.slice(text.indexOf("    steps:\n")).split(/\n(?= {6}- )/).slice(1);

describe("intake.yml", () => {
  const text = workflow("intake.yml");
  it("runs every 15 minutes and on demand: the checker, then the adopt bot with the workflow's token", () => {
    expect(text).toMatch(/schedule:\n {4}- cron: "\*\/15 \* \* \* \*"\n {2}workflow_dispatch:/);
    const runs = steps(text).map((s) => /run: (?:gh auth setup-git && )?(npm run .+)/.exec(s)?.[1]).filter(Boolean);
    expect(runs).toEqual(["npm run fixtures -- fetch", "npm run intake -- check --json", "npm run intake -- adopt --json"]);
  });
  it("gives the checker's token only to the steps that use it, and the workflow's token only to the adopt bot; the checkout keeps none", () => {
    const all = steps(text), secret = /\$\{\{ secrets\.M3A_INTAKE_CHECKER_TOKEN \}\}/, using = (re: RegExp) => all.filter((s) => re.test(s)).map((s) => /id: (\w+)|run: (.+)/.exec(s)?.slice(1).find(Boolean));
    expect(text.slice(0, text.indexOf("    steps:\n"))).not.toMatch(/secrets\.|GH_TOKEN/);
    expect(using(secret)).toEqual(["store", "check", "gh auth setup-git && npm run intake -- adopt --json"]);
    expect(using(/GH_TOKEN: \$\{\{ github\.token \}\}/)).toEqual(["gh auth setup-git && npm run intake -- adopt --json"]);
    expect([all.find((s) => s.includes("actions/checkout@"))!, all.some((s) => /run: npm ci --ignore-scripts\n/.test(`${s}\n`))]).toEqual([expect.stringMatching(/\n {10}persist-credentials: false/), true]);
  });
  it("does nothing and says so when no hosted store is linked: every step after the first waits on it", () => {
    const [first, ...rest] = steps(text), script = /run: \|\n((?: {10}.*\n)+)/.exec(`${first!}\n`)![1]!.replace(/^ {10}/gm, "");
    const dir = mkdtempSync(join(tmpdir(), "m3a-wf-")), out = join(dir, "output");
    const run = (env: Record<string, string>) => {
      rmSync(out, { force: true });
      const said = spawnSync("bash", ["-c", script], { env: { PATH: process.env.PATH!, GITHUB_OUTPUT: out, ...env }, encoding: "utf8" }).stdout;
      return [readFileSync(out, "utf8"), said];
    };
    try {
      expect(run({})).toEqual(["linked=false\n", expect.stringMatching(/^::notice title=intake::No hosted store is linked \(O8: M3A_INTAKE_URL and M3A_INTAKE_CHECKER_TOKEN unset among the repository's Actions secrets\): nothing to check or adopt/)]);
      expect(run({ M3A_INTAKE_URL: "https://intake.example" })).toEqual(["linked=false\n", expect.stringMatching(/\(O8: M3A_INTAKE_CHECKER_TOKEN unset among/)]);
      expect(run({ M3A_INTAKE_URL: "https://intake.example", M3A_INTAKE_CHECKER_TOKEN: "s" })).toEqual(["linked=true\n", ""]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    for (const s of rest) expect(s, s).toMatch(/^ {6}- if: (?:(?:always\(\) && )?steps\.store\.outputs\.linked == 'true'|\$\{\{ !cancelled\(\) && steps\.store\.outputs\.linked == 'true' && steps\.check\.outputs\.checked == 'true' \}\})\n/);
  });
  it("runs the adopt bot once the checker has run to its end, even when the store refused a move, and not after a check that threw", () => {
    const adopt = steps(text).find((s) => s.includes("run: gh auth setup-git && npm run intake -- adopt"))!, check = steps(text).find((s) => s.includes("run: npm run intake -- check"))!;
    expect(check).toMatch(/\n {8}id: check\n/);
    expect(adopt).toMatch(/^ {6}- if: \$\{\{ !cancelled\(\) && steps\.store\.outputs\.linked == 'true' && steps\.check\.outputs\.checked == 'true' \}\}\n/);
  });
});

describe("library-gates.yml", () => {
  it("runs every set's license check, then the library-pr gate set, on every pull request that touches library/sets/", () => {
    const text = workflow("library-gates.yml");
    expect(text).toMatch(/on:\n {2}pull_request:\n {4}paths:\n {6}- "library\/sets\/\*\*"\n/);
    expect(steps(text).map((s) => /run: (.+)/.exec(s)?.[1]).filter(Boolean)).toEqual(["npm ci", "npm run fixtures -- fetch", "npm run license -- check library --json", "npm run gate -- library-pr --json"]);
  });
});

describe("intake-deploy.yml", () => {
  const text = workflow("intake-deploy.yml"), all = steps(text);
  it("deploys by manual dispatch alone: the D1 migrations, then the Worker, with a pinned wrangler and no install scripts", () => {
    expect(text).toMatch(/\non:\n {2}workflow_dispatch:\n\n/);
    expect(text).toMatch(/\npermissions:\n {2}contents: read\n/);
    expect(text).toMatch(/\n {2}npm_config_ignore_scripts: "true"\n/);
    const wrangler = all.map((s) => /npx --yes (wrangler@\S+) (.+?) --(?:remote|config)/.exec(s)?.slice(1).join(" ")).filter(Boolean);
    expect(wrangler).toEqual(["wrangler@4.151.2 d1 migrations apply m3a-intake", "wrangler@4.151.2 deploy"]);
    expect(all.find((s) => s.includes("actions/checkout@"))!).toMatch(/\n {10}persist-credentials: false/);
  });
  it("gives the Cloudflare secrets to the two wrangler steps alone, and fails saying what to set when they are unset", () => {
    expect(text.slice(0, text.indexOf("    steps:\n"))).not.toMatch(/secrets\./);
    expect(all.filter((s) => s.includes("secrets.")).map((s) => /name: (.+)/.exec(s)?.[1])).toEqual(["Apply the D1 migrations", "Deploy the Worker"]);
    expect(all[3]).toMatch(/\[ -n "\$CLOUDFLARE_API_TOKEN" \] && \[ -n "\$CLOUDFLARE_ACCOUNT_ID" \] \|\| \{ echo "::error::[^"]+"; exit 1; \}/);
  });
  // the guard's script run on a wrangler.jsonc as Actions runs it: its exit status and all it printed, stderr too
  const guard = all[2]!, script = /run: \|\n((?: {10}.*\n)+)/.exec(`${guard}\n`)![1]!.replace(/^ {10}/gm, "");
  const run = (config: string) => {
    const dir = mkdtempSync(join(tmpdir(), "m3a-wf-"));
    try {
      mkdirSync(join(dir, "services/intake"), { recursive: true });
      writeFileSync(join(dir, "services/intake/wrangler.jsonc"), config);
      const r = spawnSync("bash", ["-e", "-c", script], { cwd: dir, env: { PATH: process.env.PATH! }, encoding: "utf8" });
      return [r.status, `${r.stdout}${r.stderr}`.trim()];
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  // the committed file with these four values in, whatever it holds now, however it spaces them and whatever its
  // comments quote: the runbook commits them a step at a time
  const committed = readFileSync(join(ROOT, "services/intake/wrangler.jsonc"), "utf8");
  const put = (text: string, key: string, value: string) => replaceOutsideComments(text, new RegExp(String.raw`"${key}"\s*:\s*"[^"]*"`), `"${key}": "${value}"`);
  const set = (owner: string, client: string, origins: string, db: string) =>
    put(put(put(put(committed, "OWNER", owner), "GITHUB_CLIENT_ID", client), "PAGE_ORIGINS", origins), "database_id", db);
  const unfilled = set("", "", "", "00000000-0000-0000-0000-000000000000");
  const filled = set("github:1000", "Ov23liabc", "http://localhost:5173", "3f1c2a9e-5b7d-4e2a-9c1b-0d8e7f6a5b4c");

  it("refuses, before any wrangler step, a wrangler.jsonc whose vars or database id aren't committed filled in: a deploy would wipe those set by hand", () => {
    expect(/name: (.+)/.exec(guard)?.[1]).toBe("Refuse a wrangler.jsonc not filled in");
    expect(run(unfilled)).toEqual([1, "::error::commit services/intake/wrangler.jsonc with OWNER (github:<id>), GITHUB_CLIENT_ID, PAGE_ORIGINS, database_id filled in first: a deploy sets the Worker vars to the committed ones (services/intake/README.md)"]);
    expect(run(filled.replace('"github:1000"', '"octocat"'))).toEqual([1, expect.stringMatching(/with OWNER \(github:<id>\) filled in first/)]);
    expect(run(filled)).toEqual([0, ""]);
  });
  it("reads wrangler.jsonc as wrangler does: comments and trailing commas outside strings, a BOM, CRLF or CR line ends, an id in capitals; one that doesn't parse is refused saying why, never with a stack", () => {
    // each case edits `filled` where set() wrote, or by a pattern any spacing matches, and adds a comma only where
    // none is, a comment between a value and its comma included: the committed file may hold trailing commas and
    // comments of its own, and OWNER may come last; each case must change the file (a pattern that matched nothing
    // would test nothing)
    const gap = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*)*`, comma = (re: string) => new RegExp(String.raw`(${re})(?!${gap},)`);
    const owner = new RegExp(String.raw`"OWNER": "github:1000"(\s*,)?`), origins = /"PAGE_ORIGINS": "http:\/\/localhost:5173"/, vars = /"vars"\s*:\s*\{/;
    const changed = (config: string) => (expect(config).not.toBe(filled), config);
    const at = (text: string, pattern: RegExp, by: string) => replaceOutsideComments(text, pattern, by);
    // T1's other reader of the file, readJsonc (packages/tools/test/intake-d1.ts), reads each as the guard does
    const owned = (config: string) => (readJsonc(config) as { vars?: { OWNER?: string } }).vars?.OWNER;
    for (const [what, config] of [
      ["a comment after a value", at(filled, owner, "$& // the owner's\n")],
      ["block comments, one after a brace and one on lines of its own", at(filled, vars, "$& /* public */\n    /* the owner,\n       the app */")],
      // the test's own trailing commas, so the case changes a file that has its own, and the file's where it has none
      ["trailing commas", at(at(at(at(filled, vars, '"x_list": [1, 2, ], "x_object": { "a": 1, }, $&'), comma('"PAGE_ORIGINS": "[^"]*"'), "$1,"), comma(String.raw`"migrations_dir"\s*:\s*"[^"]*"`), "$1,"), new RegExp(String.raw`\}(${gap}),?(${gap}\])`), "}$1,$2")],
      ["a value holding // and /*, a comma and a brace", at(filled, origins, '"PAGE_ORIGINS": "http://localhost:5173,https://m3a.example/*,}"')],
      ["a BOM and CRLF line ends", `\uFEFF${filled.replace(/\r?\n/g, "\r\n")}`],
      // a line comment ends at a CR as at an LF, as wrangler reads it
      ["CR-only line ends, a comment after a value", at(filled, owner, "$& // the owner's\n").replace(/\r?\n/g, "\r")],
      ["an id in capitals", filled.replace("3f1c2a9e-5b7d-4e2a-9c1b-0d8e7f6a5b4c", "3F1C2A9E-5B7D-4E2A-9C1B-0D8E7F6A5B4C")],
    ]) expect([what, ...run(changed(config!)), owned(config!)]).toEqual([what, 0, "", "github:1000"]);
    // a comment's text is no value: one that holds "OWNER": "github:2" doesn't fill OWNER in
    const commented = at(unfilled, /"OWNER": ""(\s*,)?/, '$& // "OWNER": "github:2",\n');
    expect(commented).not.toBe(unfilled);
    expect([...run(commented), owned(commented)]).toEqual([1, expect.stringMatching(/with OWNER \(github:<id>\), GITHUB_CLIENT_ID/), ""]);
    // nor is a file that doesn't parse, refused on one line though the parser quotes lines of it; a comma follows a
    // value, so wrangler refuses one alone in brackets or braces, and so does this; a backslash escapes only what JSON
    // lets it, so one before a line separator inside a string ends no string early and opens no comment there
    for (const config of [
      at(filled, /"OWNER": "github:1000"/, '"OWNER": "github:1000" "x"'),
      at(filled, /"OWNER": "github:1000"/, '"OWNER": github'),
      at(filled, origins, '"PAGE_ORIGINS": "localhost/*\\\u2028*/x"'),
      // opened where nothing after it can close it
      `${filled}\n/* unclosed`,
      at(filled, vars, '"extra": [,], $&'),
      at(filled, vars, '"extra": {,}, $&'),
      "",
    ]) {
      if (config) changed(config);
      expect(run(config)).toEqual([1, expect.stringMatching(/^::error::services\/intake\/wrangler\.jsonc does not parse \([^\n]+\): fix it and commit it$/)]);
      expect(() => readJsonc(config)).toThrow(SyntaxError);
    }
  });
});

describe("ci.yml's hosted contract", () => {
  const text = workflow("ci.yml"), job = text.slice(text.indexOf("\n  intake-contract:\n"));
  it("runs only by manual dispatch with the gate intake-contract, failing unset, its secret on the step that runs the suite alone", () => {
    expect(job).toMatch(/\n {4}if: github\.event_name == 'workflow_dispatch' && inputs\.gate == 'intake-contract'\n/);
    expect(text).toMatch(/\n {4}if: github\.event_name == 'workflow_dispatch' && inputs\.gate != 'intake-contract'\n/);
    const all = steps(job), secret = all.filter((s) => s.includes("secrets."));
    expect([secret.length, secret[0]].map(String)).toEqual(["1", expect.stringContaining("npx vitest run packages/tools/test/intake-contract.test.ts")]);
    expect(secret[0]).toMatch(/\[ -n "\$M3A_INTAKE_HOSTED" \] \|\| \{ echo "::error::[^"]+"; exit 1; \}/);
    expect([all.find((s) => s.includes("actions/checkout@"))!, all.some((s) => /run: npm ci --ignore-scripts\n/.test(`${s}\n`))]).toEqual([expect.stringMatching(/\n {10}persist-credentials: false/), true]);
    expect(text.slice(0, text.indexOf("\njobs:"))).not.toMatch(/secrets\./);
  });
});

describe("ci.yml's jobs", () => {
  const text = workflow("ci.yml");
  /** A job's text, from its key to the next job's. */
  const job = (name: string) => {
    const from = text.indexOf(`\n  ${name}:\n`), rest = text.slice(from + 1), end = rest.slice(1).search(/\n {2}[\w-]+:\n/);
    return end < 0 ? rest : rest.slice(0, end + 1);
  };
  it("gives each dispatched gate a concurrency group of its own: a dispatch never cancels another gate's run", () => {
    expect(text).toMatch(/\nconcurrency:\n(?: {2}#.*\n)* {2}group: ci-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}-\$\{\{ inputs\.gate \}\}\n {2}cancel-in-progress: true\n/);
  });
  it("runs each job that installs Playwright's browser on ubuntu-24.04: Playwright 1.56.1 installs none on 26.04 (D155)", () => {
    const names = [...text.matchAll(/\n {2}([\w-]+):\n/g)].map((m) => m[1]!), browser = names.filter((n) => job(n).includes("npx playwright install"));
    expect(browser.map((n) => [n, /\n {4}runs-on: (.+)\n/.exec(job(n))?.[1]])).toEqual([["t2", "ubuntu-24.04"], ["three-next", "ubuntu-24.04"], ["gate", "ubuntu-24.04"]]);
  });
  it("runs T1 on every push as two jobs side by side, each half of its files, T0 in the first alone, neither cancelling the other (WP-F.15)", () => {
    const t1 = job("t0-t1"), runs = steps(t1).filter((s) => /run: npm (?:run check|test)\b/.test(s)).map((s) => s.replace(/\n *#.*/g, "").trim());
    expect(t1).toMatch(/\n {4}if: github\.event_name == 'push'\n(?: {4}[\w-]+: .+\n)* {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n {8}shard: \[1, 2\]\n/);
    expect(runs).toEqual(["- if: matrix.shard == 1\n        run: npm run check -- --json", "- run: npm test -- --shard ${{ matrix.shard }}/2 --json"]);
  });
  it("fetches the held-out rigs before T1, T2 and a gate run, so a cold cache fails none of them", () => {
    const fetch = 'run: for m in bench/results/heldout/*/run-*/rig.json; do npm run fixtures -- fetch --manifest "$m"; done';
    for (const [name, runs] of [["t0-t1", "npm test"], ["t2", "npm run e2e"], ["gate", "npm run gate"]]) {
      const all = steps(job(name!)), at = all.findIndex((s) => s.includes(fetch));
      expect([name, at >= 0 && at < all.findIndex((s) => s.includes(`run: ${runs!} --`))]).toEqual([name, true]);
    }
  });
  it("fetches the pins before T1, T2 and a gate run: the library sweeps read my-3d2dge's sources, and an evicted cache holds none (D155)", () => {
    for (const [name, runs] of [["t0-t1", "npm test"], ["t2", "npm run e2e"], ["gate", "npm run gate"]]) {
      const all = steps(job(name!)), at = all.findIndex((s) => /run: npm run pins -- fetch$/m.test(s));
      expect([name, at >= 0 && at < all.findIndex((s) => s.includes(`run: ${runs!} --`))]).toEqual([name, true]);
    }
  });
  it("sweeps the rates in full on a runner of its own, beside T2 on every pull request, no step skipped or let fail: the rigs fetched first, the cache only restored (D126)", () => {
    const rates = job("rates"), all = steps(rates), on = (j: string) => /\n {4}if: (.+)\n/.exec(j)?.[1];
    // a job's own keys, and each step's: no `needs` either way, no `continue-on-error`, no condition but the job's
    const keys = (j: string) => [...j.matchAll(/^ {4}([\w-]+):/gm)].map((m) => m[1]), stepKeys = (s: string) => [...s.matchAll(/^ {6}- ([\w-]+):|^ {8}([\w-]+):/gm)].map((m) => m[1] ?? m[2]);
    expect([on(rates), on(job("t2"))]).toEqual(["github.event_name == 'pull_request'", "github.event_name == 'pull_request'"]);
    expect([keys(rates), keys(job("t2"))]).toEqual([["name", "if", "runs-on", "timeout-minutes", "steps"], ["name", "if", "runs-on", "timeout-minutes", "steps"]]);
    expect(all.map(stepKeys)).toEqual([["uses"], ["uses", "with"], ["uses", "with"], ["run"], ["run"], ["run"]]);
    expect(all.map((s) => /run: (.+)/.exec(s)?.[1]).filter(Boolean)).toEqual(["npm ci", "npm run fixtures -- fetch", "npm run test:full -- tools/sweep/rates.test.ts"]);
    // restored, never saved: T2's run saves the cache with the held-out rigs in it
    expect(all.filter((s) => s.includes("actions/cache")).map((s) => /uses: (actions\/cache[\w/]*)@[0-9a-f]{40} /.exec(s)?.[1])).toEqual(["actions/cache/restore"]);
  });
  it("names in its dispatch input the gates that run there: every one that runs no benchmark agent (the claude CLI isn't on a runner)", () => {
    const description = /\n {8}description: "([^"]+)"\n/.exec(text)![1]!, [here, elsewhere] = description.split(". ");
    const named = (words: string) => (words.match(/G\d+(?:-G\d+)?|library-pr/g) ?? []).flatMap((n) => {
      const [a, b] = n.split("-G").map((x) => +x.replace(/^G/, ""));
      return n === "library-pr" ? [n] : Array.from({ length: (b ?? a!) - a! + 1 }, (_, i) => `G${a! + i}`);
    });
    const bench = (g: string) => GATES[g]!.some(([, script]) => script === "bench");
    expect(named(here!).sort()).toEqual(Object.keys(GATES).filter((g) => !bench(g)).sort());
    expect(named(elsewhere!).sort()).toEqual(Object.keys(GATES).filter(bench).sort());
    expect(here).toMatch(/intake-contract/);
  });
});
