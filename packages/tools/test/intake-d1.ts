// A stand-in for Cloudflare's D1 over node:sqlite (D156), for the tests of the intake Worker
// (services/intake/src/worker.ts): a fresh in-memory database with every migration in services/intake/migrations
// applied in order, statements bound by position, a batch run as one transaction, and the Worker's environment around
// it (the owner, the checker's and the owner's tokens, the sign-in's GitHub app and the pages that may sign in), and
// wrangler.jsonc read as wrangler reads it. SQLite is what D1 runs, so the schema's checks and triggers act here as
// they do there.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "../../../services/intake/src/d1.ts";
import { serve, type Deps, type Env } from "../../../services/intake/src/worker.ts";

const MIGRATIONS = join(import.meta.dirname, "../../../services/intake/migrations");

/** A D1Database over a fresh in-memory SQLite with the intake's migrations applied; `sql` is the database itself. */
export function sqliteD1(): D1Database & { sql: DatabaseSync } {
  const sql = new DatabaseSync(":memory:");
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort()) sql.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  const runNow = (q: string, values: SQLInputValue[]): D1Result => ({ results: [], meta: { changes: Number(sql.prepare(q).run(...values).changes) } });
  const statement = (q: string, values: SQLInputValue[] = []): D1PreparedStatement & { now(): D1Result } => ({
    bind: (...v) => statement(q, v),
    first: async <T,>() => (sql.prepare(q).get(...values) ?? null) as T | null,
    all: async <T,>() => ({ results: sql.prepare(q).all(...values) as T[], meta: { changes: 0 } }),
    run: async () => runNow(q, values),
    now: () => runNow(q, values),
  });
  return {
    sql,
    prepare: (q) => statement(q),
    async batch(list) {
      sql.exec("begin");
      try {
        const out = list.map((s) => (s as ReturnType<typeof statement>).now());
        sql.exec("commit");
        return out;
      } catch (err) {
        sql.exec("rollback");
        throw err;
      }
    },
  };
}

/** The owner's account, and the checker's and owner's tokens, as the tests' Worker has them. */
export const TEST_OWNER = "github:1000", CHECKER = "checker-token-0123456789abcdef0123456789", OWNER = "owner-token-0123456789abcdef0123456789ab";

/** A Worker environment on a fresh stand-in database, with `more` over the defaults. */
export function testEnv(more: Partial<Env> = {}): Env & { DB: ReturnType<typeof sqliteD1> } {
  return { DB: sqliteD1(), OWNER: TEST_OWNER, CHECKER_TOKEN: CHECKER, OWNER_TOKEN: OWNER, GITHUB_CLIENT_ID: "test-client", GITHUB_CLIENT_SECRET: "test-secret", PAGE_ORIGINS: "http://localhost:4177", ...more } as Env & { DB: ReturnType<typeof sqliteD1> };
}

/** A fetch that answers from the Worker on `env` in this process (at https://intake.test), dated by `now`; `github`
 *  answers the Worker's own calls to GitHub at sign-in (none by default). */
export function workerFetch(env: Env, now: () => Date, github: typeof fetch = () => Promise.reject(new Error("no GitHub in this test"))): typeof fetch {
  const deps: Deps = { fetch: github, now };
  return ((input: string | URL | Request, init?: RequestInit) => serve(new Request(input, init), env, deps)) as typeof fetch;
}

/** Adds a contributor key's hash for `uid` straight to the database, as signing in and adding it would. */
export function seedKey(env: Env & { DB: ReturnType<typeof sqliteD1> }, uid: string, keyHash: string, at = 0): void {
  env.DB.sql.prepare("insert into contributor_keys (hash, uid, label, created_at) values (?, ?, ?, ?)").run(keyHash, uid, "test", at);
}

/** `text` with `pattern`'s first match outside comments replaced by `by` (its `$1` and `$&` as String.replace reads
 *  them): a key a comment quotes is left in the comment. The tests edit services/intake/wrangler.jsonc so, whatever
 *  comments the owner commits in it. */
export function replaceOutsideComments(text: string, pattern: RegExp, by: string): string {
  const one = new RegExp(pattern.source, pattern.flags.replace("g", ""));
  // comments blanked to as many spaces, strings kept, so every offset stays the text's
  const blank = text.replace(/("(?:[^"\\]|\\[\s\S])*")|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, (m, s: string | undefined) => s ?? " ".repeat(m.length));
  const m = one.exec(blank);
  if (!m) return text;
  return text.slice(0, m.index) + text.slice(m.index, m.index + m[0].length).replace(one, by) + text.slice(m.index + m[0].length);
}

/** `text` read as wrangler reads a .jsonc file (services/intake/wrangler.jsonc): one byte-order mark first, then JSON
 *  with line comments (to the end of the line, LF or CR), block comments and a comma after an object's or an array's
 *  last value dropped, outside strings. Anything else JSON refuses is refused, as JSON.parse throws it. */
export function readJsonc(text: string): unknown {
  let out = "", at = text.startsWith("\uFEFF") ? 1 : 0, comma = -1, last = "";
  while (at < text.length) {
    const c = text[at]!;
    if (c === '"') {
      // a string as it stands, escapes and all (one not closed runs to the end, which JSON refuses)
      let end = at + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      out += text.slice(at, end + 1);
      [at, comma, last] = [end + 1, -1, c];
    } else if (c === "/" && text[at + 1] === "/") {
      while (at < text.length && text[at] !== "\n" && text[at] !== "\r") at++;
    } else if (c === "/" && text[at + 1] === "*") {
      const end = text.indexOf("*/", at + 2);
      if (end < 0) throw new SyntaxError("a block comment is never closed (no */)");
      [out, at] = [`${out} `, end + 2];
    } else {
      // a comma waits for what follows it: dropped before a closing bracket, if a value came before it
      if ((c === "}" || c === "]") && comma >= 0) out = out.slice(0, comma) + out.slice(comma + 1);
      if (c !== " " && c !== "\t" && c !== "\n" && c !== "\r") [comma, last] = [c === "," && last !== "" && !"[{,".includes(last) ? out.length : -1, c];
      out += c;
      at++;
    }
  }
  return JSON.parse(out);
}
