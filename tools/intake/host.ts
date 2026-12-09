// The intake tools' Node side (PLAN.md §5.9, WP-9.1a): the store the checker and the adopt bot act on (the local one
// under .cache/intake/, or the hosted one once O8's Worker is deployed: its URL and the checker's token in the
// environment, the repository's Actions secrets M3A_INTAKE_URL and M3A_INTAKE_CHECKER_TOKEN, the owner's fixed id read
// from the Worker's OWNER, D156; the adopt bot's dry run reads it with the owner's token too, and moves nothing), the
// library of a checkout (its library/sets/ at every shipped tier, opened afresh: a scratch checkout's files change
// under the adopt bot), and the clock. Nothing here reads a secret it isn't given, and nothing prints one.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { directory, openLibrary } from "../../packages/library/src/node.ts";
import { IntakeError, hostedOwner, hostedStore, localStore, memoryFiles, type IntakeStore, type Role } from "../../packages/tools/src/intake/index.ts";
import { INTAKE_DIR, intakeFiles } from "../../packages/tools/src/node/intake.ts";
import type { LibraryAccess } from "../../packages/tools/src/registry/registry.ts";
import { SHIPPED } from "../../packages/tools/src/tools/library-submit.ts";

/** The owner's identity in the local store: the reviewer `m3a review` decides as (packages/tools/src/node/intake.ts),
 *  fixed. The hosted store's is the owner's GitHub numeric id, `github:<id>`, the Worker's OWNER. */
export const LOCAL_OWNER = "owner";

/** The environment the hosted store is reached with: the repository's Actions secrets once O8's Worker is deployed,
 *  its URL and the checker's token. intake.yml does nothing without both. */
export const HOSTED_ENV = ["M3A_INTAKE_URL", "M3A_INTAKE_CHECKER_TOKEN"] as const;

/** The hosted store's settings from `env`: both of HOSTED_ENV, or neither (null: not linked); one alone is a refusal
 *  naming the other, so a half-linked project never falls back to the local store unnoticed. */
export function hostedEnv(env: NodeJS.ProcessEnv = process.env): Record<(typeof HOSTED_ENV)[number], string> | null {
  const set = HOSTED_ENV.filter((k) => env[k]?.trim());
  if (!set.length) return null;
  if (set.length < HOSTED_ENV.length) throw new IntakeError("E_KEY", `the hosted store is half linked: ${HOSTED_ENV.filter((k) => !set.includes(k)).join(", ")} missing (the repository's Actions secrets, O8)`);
  return Object.fromEntries(HOSTED_ENV.map((k) => [k, env[k]!.trim()])) as Record<(typeof HOSTED_ENV)[number], string>;
}

/** A store the checker (or the adopt bot, which moves states as the checker does) acts on: which, the owner's fixed
 *  identity there (the hosted one's read from the store's own settings, never from a decision's record), and the local
 *  store's directory (null when hosted). */
export interface Opened {
  store: IntakeStore;
  owner(): Promise<string>;
  dir: string | null;
}

/** The checker's store: hosted when `env` links it (its fetch `fetch`), else the local one in `dir` (the working
 *  directory's .cache/intake/ by default), dated by `today`. */
export function checkerStore(opts: { cwd?: string; dir?: string; env?: NodeJS.ProcessEnv; today?: () => string; role?: Role; id?: string; fetch?: typeof fetch } = {}): Opened {
  const h = hostedEnv(opts.env);
  if (h) {
    const o = { url: h.M3A_INTAKE_URL, token: h.M3A_INTAKE_CHECKER_TOKEN, setting: "M3A_INTAKE_CHECKER_TOKEN", fetch: opts.fetch ?? fetch };
    return { store: hostedStore(o), owner: () => hostedOwner(o), dir: null };
  }
  const dir = opts.dir ?? join(opts.cwd ?? process.cwd(), INTAKE_DIR);
  return { store: localStore({ files: intakeFiles(dir), role: opts.role ?? "checker", ...(opts.id ? { id: opts.id } : {}), today: opts.today ?? today }), owner: async () => LOCAL_OWNER, dir };
}

/** The store the adopt bot's dry run reads (`npm run intake -- adopt --dry-run`): the checker's (checkerStore), or,
 *  where M3A_INTAKE_URL and the owner's token M3A_INTAKE_OWNER_TOKEN are set and the checker's token isn't (the owner's
 *  terminal, services/intake/README.md), the hosted one read as the owner, who reads every submission and the owner's
 *  id: a dry run moves nothing (dryStore). The owner's token without the URL is E_KEY, as m3a review's is. */
export function dryRunStore(opts: { cwd?: string; env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {}): Opened {
  const env = opts.env ?? process.env, url = env.M3A_INTAKE_URL?.trim(), owner = env.M3A_INTAKE_OWNER_TOKEN?.trim();
  if (owner && !url) throw new IntakeError("E_KEY", "the hosted store is half linked for the owner: M3A_INTAKE_URL missing; set it with M3A_INTAKE_OWNER_TOKEN for a dry run on the hosted queue, or unset M3A_INTAKE_OWNER_TOKEN for the local one");
  if (url && !env.M3A_INTAKE_CHECKER_TOKEN?.trim()) {
    if (!owner) throw new IntakeError("E_KEY", "the hosted store is half linked: a dry run reads it with M3A_INTAKE_OWNER_TOKEN (the owner's) or M3A_INTAKE_CHECKER_TOKEN (the repository's Actions secret, O8), and neither is set");
    const o = { url, token: owner, setting: "M3A_INTAKE_OWNER_TOKEN", fetch: opts.fetch ?? fetch };
    return { store: hostedStore(o), owner: () => hostedOwner(o), dir: null };
  }
  return checkerStore({ ...opts, env });
}

/** `store` for a dry run: it reads as `store` does, and says each move it would make with `say` instead of making it,
 *  refusing one the store would refuse in the store's words (the move made on a copy of the submission alone, in a
 *  local store in memory) and answering the submission as moved; it submits and decides nothing. */
export function dryStore(store: IntakeStore, say: (line: string) => void): IntakeStore {
  return {
    ...store,
    async advance(id, to, more = {}) {
      const s = await store.get(id);
      if (!s) throw new IntakeError("E_NO_SUBMISSION", `no submission ${JSON.stringify(id)}`);
      const files = memoryFiles();
      files.write(`${s.id}.json`, JSON.stringify(s));
      const moved = await localStore({ files, role: "checker", today: () => s.date }).advance(s.id, to, more);
      say(`dry run: would move ${id} from ${s.state} to ${to}${more.reason ? `: ${more.reason}` : ""}`);
      return moved;
    },
    async submit() {
      throw new IntakeError("E_ROLE", "a dry run submits nothing");
    },
    async decide() {
      throw new IntakeError("E_ROLE", "a dry run decides nothing");
    },
  };
}

/** Today, YYYY-MM-DD, by the wall clock (the CLI's; tests give their own). */
export const today = (): string => new Date().toISOString().slice(0, 10);

/** SHA-256 of a text's UTF-8 bytes, in hex (Node's: the same as core's, faster). */
export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** The library of the checkout whose library/sets/ is `sets`, at every shipped tier, opened afresh with its lock and
 *  its license texts (library/LICENSES/), no installed pack joining: what a pull request holds, nothing else. */
export function libraryAt(sets: string): LibraryAccess {
  const source = directory(sets), library = openLibrary({ dir: sets, source, packs: {}, tiers: SHIPPED, warn: () => {} });
  const licenseText = (id: string) => {
    const f = join(sets, "..", "LICENSES", `${id}.txt`);
    return existsSync(f) ? readFileSync(f, "utf8") : null;
  };
  return { library, source, licenseText, tiers: SHIPPED, warnings: [] };
}
