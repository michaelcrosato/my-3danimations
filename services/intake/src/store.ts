// The intake Worker's queries on D1 (PLAN.md §5.9, D156): the submit handler's store, a submission read whole with its
// latest decision, the lists each role may read, the checker's moves and the owner's decision, each a check on what is
// there then one conditional write, so a request that raced past the check changes nothing. The checks and their
// words are the local store's (packages/tools/src/intake/local.ts), which every backend matches; the schema's
// triggers (../migrations) hold the same moves again. Who may call which is the Worker's (./worker.ts).
import { CHECKER_MOVES, STATES, VERDICTS, isHash, isSubmissionId, type Decision, type ListFilter, type State, type Submission } from "../../../packages/tools/src/intake/types.ts";
import type { D1Database } from "./d1.ts";
import { PER_DAY, sha256, type SubmissionRow, type SubmitStore } from "./handler.ts";

/** A refusal the Worker answers with: its HTTP status and `{ error: "E_CODE: message" }`. */
export class Refusal extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const DAY = 86_400_000, DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The most characters a bounce's or return's reason takes, and a decision's note (the schema's checks). */
export const REASON_MAX = 2000, NOTE_MAX = 4000;
/** The most bytes a check report takes, as JSON (a move's whole body is at most 256 KiB, the Worker's cap). */
export const REPORT_MAX = 200_000;
/** How much one page of a list carries: at most this many submissions, and past the first, at most this many
 *  characters of text and report together, so no answer makes the Worker parse and send more than about half a MiB. */
export const PAGE_ROWS = 100, PAGE_CHARS = 524_288;

/** A submissions row with its latest decision joined, as SELECT reads it. */
interface Row {
  id: string;
  contributor: string;
  kind: Submission["kind"];
  body: string;
  improves: string | null;
  content: string;
  motion: string | null;
  state: State;
  reason: string | null;
  report: string | null;
  submitted_on: string;
  verdict: Decision["as"] | null;
  d_hash: string | null;
  note: string | null;
  decided_by: string | null;
  decided_on: string | null;
}

const SELECT = `select s.id, s.contributor, s.kind, s.body, s.improves, s.content, s.motion, s.state, s.reason, s.report, s.submitted_on,
  d.verdict, d.hash as d_hash, d.note, d.decided_by, d.decided_on
  from submissions s left join decisions d on d.id = (select max(x.id) from decisions x where x.submission = s.id)`;

/** A row as the IntakeStore's Submission. */
function submissionOf(r: Row): Submission {
  return {
    id: r.id, contributor: r.contributor, kind: r.kind, text: r.body, improves: r.improves, content: r.content, motion: r.motion, state: r.state, reason: r.reason, report: r.report === null ? null : (JSON.parse(r.report) as unknown),
    decision: r.verdict ? { as: r.verdict, hash: r.d_hash!, note: r.note ?? "", by: r.decided_by!, date: r.decided_on! } : null, date: r.submitted_on,
  };
}

/** The submission `id` whole, or null when there is none. */
export async function read(db: D1Database, id: string): Promise<Submission | null> {
  if (!isSubmissionId(id)) return null;
  const r = await db.prepare(`${SELECT} where s.id = ?1`).bind(id).first<Row>();
  return r ? submissionOf(r) : null;
}

/** One page of the submissions matching `f`, by id, from after the id `after`; `only` narrows them to one
 *  contributor's (a contributor reads its own). `next` is the id to ask after for the next page, or null at the end.
 *  The page is sized by what its rows hold (PAGE_ROWS, PAGE_CHARS), read first without the text, so a list never reads
 *  every submission's text at once. */
export async function list(db: D1Database, f: ListFilter, only: string | null, after: string | null = null): Promise<{ submissions: Submission[]; next: string | null }> {
  if (f.state !== undefined && !STATES.includes(f.state)) throw new Refusal(400, "E_INPUT", `state is one of ${STATES.join(", ")}`);
  if (after !== null && !isSubmissionId(after)) throw new Refusal(400, "E_INPUT", "after is a submission's id, the `next` of the page before");
  if (only !== null && f.contributor !== undefined && f.contributor !== only) return { submissions: [], next: null };
  const where: string[] = [], values: string[] = [];
  const add = (sql: string, v: string | undefined | null) => {
    if (v === undefined || v === null) return;
    values.push(v);
    where.push(`${sql} ?${values.length}`);
  };
  add("s.state =", f.state);
  add("s.contributor =", only ?? f.contributor);
  add("s.motion =", f.motion);
  add("s.id >", after);
  const filter = where.length ? ` where ${where.join(" and ")}` : "";
  const { results: sizes } = await db.prepare(`select s.id, length(s.body) + coalesce(length(s.report), 0) as n from submissions s${filter} order by s.id limit ${PAGE_ROWS + 1}`).bind(...values).all<{ id: string; n: number }>();
  let take = 0, chars = 0;
  while (take < Math.min(sizes.length, PAGE_ROWS) && (take === 0 || chars + sizes[take]!.n <= PAGE_CHARS)) chars += sizes[take++]!.n;
  if (!take) return { submissions: [], next: null };
  const last = sizes[take - 1]!.id, from = values.length + 1;
  const { results } = await db.prepare(`${SELECT}${filter ? `${filter} and` : " where"} s.id <= ?${from} order by s.id`).bind(...values, last).all<Row>();
  return { submissions: results.map(submissionOf), next: take < sizes.length ? last : null };
}

/** The submit handler's store on D1, dated by `now`: the insert counts the contributor's day in the same statement, so
 *  requests that all passed the handler's count still stop at `perDay`. */
export function d1SubmitStore(db: D1Database, now: () => Date, perDay = PER_DAY): SubmitStore {
  const get = async (id: string) => {
    const r = await db.prepare("select id, contributor, kind, body, improves, content, motion, state, submitted_on from submissions where id = ?1").bind(id).first<SubmissionRow>();
    return r ?? null;
  };
  return {
    async contributor(hash) {
      return (await db.prepare("select uid from contributor_keys where hash = ?1 and revoked_at is null").bind(hash).first<{ uid: string }>())?.uid ?? null;
    },
    async count(uid, since) {
      return (await db.prepare("select count(*) as n from submissions where contributor = ?1 and created_at > ?2").bind(uid, Date.parse(since)).first<{ n: number }>())?.n ?? 0;
    },
    get,
    async insert(row) {
      const t = now().getTime();
      const done = await db
        .prepare(
          `insert into submissions (id, contributor, kind, body, improves, content, motion, state, submitted_on, created_at, updated_at)
           select ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'submitted', ?8, ?9, ?9
           where (select count(*) from submissions where contributor = ?2 and created_at > ?10) < ?11
           on conflict (id) do nothing`,
        )
        .bind(row.id, row.contributor, row.kind, row.body, row.improves, row.content, row.motion, row.submitted_on, t, t - DAY, perDay)
        .run();
      if (done.meta.changes) return { row, created: true };
      const was = await get(row.id);
      if (was) return { row: was, created: false };
      throw new Error(`E_RATE: ${perDay} submissions in the last 24 hours, the most a contributor sends; send again tomorrow`);
    },
  };
}

/** The checker's move of `id` to `to` (CHECKER_MOVES), with a bounce's or a return's reason, the check report and the
 *  motion hash it measured, at time `t`. */
export async function advance(db: D1Database, id: string, to: State, more: { reason?: string | null; report?: unknown; motion?: string | null }, t: number): Promise<Submission> {
  const s = await read(db, id);
  if (!s) throw new Refusal(404, "E_NO_SUBMISSION", `no submission ${JSON.stringify(id)}; list them with the store's list()`);
  if (!STATES.includes(to)) throw new Refusal(400, "E_INPUT", `a state is one of ${STATES.join(", ")}`);
  if (!CHECKER_MOVES[s.state].includes(to)) throw new Refusal(409, "E_STATE", `${id} is ${s.state}; the checker moves it only to ${CHECKER_MOVES[s.state].join(" or ") || (s.state === "bounced" ? "nothing (it is bounced: its contributor sends it again as a new submission)" : "nothing (it is decided)")}`);
  const reason = more.reason ?? null;
  if ((to === "bounced" || s.state === "adopted") && !reason) throw new Refusal(400, "E_INPUT", `moving ${id} to ${to} gives the contributor a reason`);
  if (reason !== null && (typeof reason !== "string" || reason.length > REASON_MAX)) throw new Refusal(400, "E_INPUT", `a reason is text of at most ${REASON_MAX} characters`);
  if (more.motion != null && !isHash(more.motion)) throw new Refusal(400, "E_INPUT", "motion is the clip's motion hash, 64 lower-case hex digits");
  const report = more.report === undefined ? undefined : JSON.stringify(more.report);
  if (report !== undefined && new TextEncoder().encode(report).length > REPORT_MAX) throw new Refusal(413, "E_SIZE", `a check report takes at most ${REPORT_MAX} bytes as JSON`);
  const done = await db
    .prepare(`update submissions set state = ?1, reason = ?2, motion = coalesce(?3, motion), report = case when ?4 then ?5 else report end, updated_at = ?6 where id = ?7 and state = ?8`)
    .bind(to, reason, more.motion ?? null, report === undefined ? 0 : 1, report ?? null, t, id, s.state)
    .run();
  if (!done.meta.changes) throw new Refusal(409, "E_STATE", `${id} moved while this move was made; list it again`);
  return (await read(db, id))!;
}

/** The owner's decision `d` on `id`, made by `by` at time `t`: applied only while `d.hash` is its content hash
 *  (recomputed from its text) and it awaits review; the same verdict on the same hash again is no change. */
export async function decide(db: D1Database, id: string, d: Omit<Decision, "by">, by: string, t: number): Promise<{ submission: Submission; applied: boolean }> {
  if (!Object.hasOwn(VERDICTS, d.as)) throw new Refusal(400, "E_INPUT", `a verdict is ${Object.keys(VERDICTS).join(", ")}, not ${JSON.stringify(d.as)}`);
  if (!isHash(d.hash) || typeof d.date !== "string" || !DATE.test(d.date)) throw new Refusal(400, "E_INPUT", "a decision gives the content hash it was made on (64 hex digits) and its date (YYYY-MM-DD)");
  const note = d.note ?? "";
  if (typeof note !== "string" || note.length > NOTE_MAX) throw new Refusal(400, "E_INPUT", `a note is text of at most ${NOTE_MAX} characters`);
  const s = await read(db, id);
  if (!s) throw new Refusal(404, "E_NO_SUBMISSION", `no submission ${JSON.stringify(id)}; list them with the store's list()`);
  const now = await sha256(s.text);
  if (now !== s.content || d.hash !== s.content) throw new Refusal(409, "E_STALE", `${id} changed since the decision was made (made on ${d.hash.slice(0, 12)}, it is ${now.slice(0, 12)} now); nothing was changed: review it again`);
  if (s.state === VERDICTS[d.as] && s.decision?.as === d.as && s.decision.hash === d.hash) return { submission: s, applied: false };
  if (s.state !== "awaiting review") throw new Refusal(409, "E_STATE", `${id} is ${s.state}, not awaiting review; only a submission awaiting review is decided`);
  const [, moved] = await db.batch([
    db
      .prepare(`insert into decisions (submission, verdict, hash, note, decided_by, decided_on, decided_at) select ?1, ?2, ?3, ?4, ?5, ?6, ?7 where exists (select 1 from submissions where id = ?1 and state = 'awaiting review' and content = ?3)`)
      .bind(id, d.as, d.hash, note, by, d.date, t),
    db.prepare(`update submissions set state = ?1, updated_at = ?2 where id = ?3 and state = 'awaiting review' and content = ?4`).bind(VERDICTS[d.as], t, id, d.hash),
  ]);
  if (!moved!.meta.changes) {
    // a request that raced this one may have made the same decision: that is no change, as it is when they don't race
    const was = (await read(db, id))!;
    if (was.state === VERDICTS[d.as] && was.decision?.as === d.as && was.decision.hash === d.hash) return { submission: was, applied: false };
    throw new Refusal(409, "E_STATE", `${id} moved while the decision was made; review it again`);
  }
  return { submission: (await read(db, id))!, applied: true };
}

/** A contributor's keys, newest first: the hash, label, and when each was added and revoked (ISO). */
export async function keysOf(db: D1Database, uid: string): Promise<{ hash: string; label: string; created_at: string; revoked_at: string | null }[]> {
  const { results } = await db.prepare("select hash, label, created_at, revoked_at from contributor_keys where uid = ?1 order by created_at desc, hash").bind(uid).all<{ hash: string; label: string; created_at: number; revoked_at: number | null }>();
  return results.map((k) => ({ hash: k.hash, label: k.label, created_at: new Date(k.created_at).toISOString(), revoked_at: k.revoked_at === null ? null : new Date(k.revoked_at).toISOString() }));
}

/** The most live keys a contributor holds at once, and keys being added at once. */
export const LIVE_KEYS = 20, PAIRINGS = 5;
/** How long a pairing code lasts (ms). */
export const PAIRING_MS = 600_000;
const CODE = /^[0-9a-f]{32}$/;

/** Starts adding a key to `uid`'s account, with its label: a one-time pairing code (32 hex digits, ten minutes) for
 *  the page to show its human, who gives it to the agent; the agent sends it with its key (pairKey). Only the code's
 *  SHA-256 is kept. */
export async function addPairing(db: D1Database, uid: string, label: unknown, t: number): Promise<{ code: string; expires: string }> {
  const l = label ?? "";
  if (typeof l !== "string" || l.length > 80) throw new Refusal(400, "E_INPUT", "a label is text of at most 80 characters");
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""), cut = t - PAIRING_MS;
  const [, made] = await db.batch([
    db.prepare("delete from pairings where created_at < ?1").bind(cut),
    db
      .prepare(
        `insert into pairings (code, uid, label, created_at) select ?1, ?2, ?3, ?4
         where (select count(*) from pairings where uid = ?2) < ?5 and (select count(*) from contributor_keys where uid = ?2 and revoked_at is null) < ?6`,
      )
      .bind(await sha256(code), uid, l, t, PAIRINGS, LIVE_KEYS),
  ]);
  if (made!.meta.changes) return { code, expires: new Date(t + PAIRING_MS).toISOString() };
  const live = (await db.prepare("select count(*) as n from contributor_keys where uid = ?1 and revoked_at is null").bind(uid).first<{ n: number }>())?.n ?? 0;
  throw live >= LIVE_KEYS ? new Refusal(400, "E_INPUT", `${LIVE_KEYS} live keys is the most a contributor holds; revoke one first`) : new Refusal(429, "E_RATE", `${PAIRINGS} keys being added at once is the most; use a code, or wait ten minutes`);
}

/** Adds the key `key` (an agent sends it with the pairing code its human was shown) to the account the code was made
 *  for, kept as its SHA-256; the code is used up with it. A key added already, or the account's twentieth, is refused. */
export async function pairKey(db: D1Database, key: string, code: unknown, t: number): Promise<{ id: string; login: string; label: string }> {
  if (typeof code !== "string" || !CODE.test(code.trim().toLowerCase())) throw new Refusal(400, "E_INPUT", "send { code }: the pairing code the contributor page showed, 32 hex digits");
  const c = await sha256(code.trim().toLowerCase()), h = await sha256(key), cut = t - PAIRING_MS;
  const [added] = await db.batch([
    db
      .prepare(
        `insert into contributor_keys (hash, uid, label, created_at, code) select ?1, p.uid, p.label, ?3, ?2 from pairings p
         where p.code = ?2 and p.created_at >= ?4 and not exists (select 1 from contributor_keys where hash = ?1)
           and (select count(*) from contributor_keys k where k.uid = p.uid and k.revoked_at is null) < ?5`,
      )
      .bind(h, c, t, cut, LIVE_KEYS),
    // the code goes with the key it added, in the same transaction, so two agents can't both use one
    db.prepare("delete from pairings where code = ?2 and exists (select 1 from contributor_keys k where k.hash = ?1 and k.code = ?2)").bind(h, c),
  ]);
  if (added!.meta.changes) {
    const who = (await db.prepare("select k.uid as id, coalesce(c.login, '') as login, k.label from contributor_keys k left join contributors c on c.id = k.uid where k.hash = ?1").bind(h).first<{ id: string; login: string; label: string }>())!;
    return who;
  }
  const p = await db.prepare("select uid from pairings where code = ?1 and created_at >= ?2").bind(c, cut).first<{ uid: string }>();
  if (!p) throw new Refusal(401, "E_KEY", "no such pairing code, or it expired (ten minutes) or was used; add the key again on the gallery's contributor page");
  if (await db.prepare("select 1 as x from contributor_keys where hash = ?1").bind(h).first()) throw new Refusal(409, "E_INPUT", "this key is added already; make a new key (openssl rand -hex 32) for a new pairing");
  throw new Refusal(400, "E_INPUT", `${LIVE_KEYS} live keys is the most a contributor holds; revoke one first`);
}

/** Revokes a contributor's own live key, for good. */
export async function revokeKey(db: D1Database, uid: string, hash: string, t: number): Promise<void> {
  const done = await db.prepare("update contributor_keys set revoked_at = ?1 where hash = ?2 and uid = ?3 and revoked_at is null").bind(t, hash, uid).run();
  if (!done.meta.changes) throw new Refusal(404, "E_INPUT", `no live key ${hash.slice(0, 12)} of yours; list them with GET /keys`);
}

