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
/** How much one page of a list carries: at most this many submissions, and past the first, as many as keep the
 *  page's JSON answer within this many bytes of UTF-8, so no answer makes the Worker parse and send more than half a
 *  MiB (a row larger alone is a page of its own). */
export const PAGE_ROWS = 100, PAGE_BYTES = 524_288;
/** A page's JSON past its rows' own (`{"submissions":[...],"next":"s-..."}`), less one: rows take a comma fewer. */
const ENVELOPE = JSON.stringify({ submissions: [], next: "s-0123456789abcdef" }).length - 1;
const utf8 = new TextEncoder();
/** The bytes of a submission's JSON as the Worker answers it: the row's `bytes`, which a list's page is sized by. */
export const jsonBytes = (s: Submission): number => utf8.encode(JSON.stringify(s)).length;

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
  bytes: number;
}

/** A submission's columns with its latest decision's, read from `rows` (the submissions table as `s`). */
const select = (rows = "submissions s") => `select s.id, s.contributor, s.kind, s.body, s.improves, s.content, s.motion, s.state, s.reason, s.report, s.submitted_on, s.bytes,
  d.verdict, d.hash as d_hash, d.note, d.decided_by, d.decided_on
  from ${rows} left join decisions d on d.id = (select max(x.id) from decisions x where x.submission = s.id)`;
const SELECT = select();

/** A row as the IntakeStore's Submission. */
function submissionOf(r: Row): Submission {
  return {
    id: r.id, contributor: r.contributor, kind: r.kind, text: r.body, improves: r.improves, content: r.content, motion: r.motion, state: r.state, reason: r.reason, report: r.report === null ? null : (JSON.parse(r.report) as unknown),
    decision: r.verdict ? { as: r.verdict, hash: r.d_hash!, note: r.note ?? "", by: r.decided_by!, date: r.decided_on! } : null, date: r.submitted_on,
  };
}

/** The row `id` whole, its `bytes` too, or null when there is none. */
async function readRow(db: D1Database, id: string): Promise<Row | null> {
  return isSubmissionId(id) ? db.prepare(`${SELECT} where s.id = ?1`).bind(id).first<Row>() : null;
}

/** The submission `id` whole, or null when there is none. */
export async function read(db: D1Database, id: string): Promise<Submission | null> {
  const r = await readRow(db, id);
  return r ? submissionOf(r) : null;
}

/** How many of `rows` (in id order) one page answers: PAGE_ROWS at most, and past the first, as many as keep the
 *  page's JSON within PAGE_BYTES, by each row's `bytes`. */
function fit(rows: { bytes: number }[]): number {
  let take = 0, used = ENVELOPE;
  while (take < Math.min(rows.length, PAGE_ROWS) && (take === 0 || used + rows[take]!.bytes + 1 <= PAGE_BYTES)) used += rows[take++]!.bytes + 1;
  return take;
}

/** The index a list reads for each set of its filters (the contributor's being `only` too), named in its statements
 *  so their plan never rests on what ANALYZE measured: with statistics, SQLite reads the one-column index of a motion
 *  many rows share, every contributor's rows with it, to list one contributor's. All three filters at once read the
 *  contributor's rows with that motion and check each one's state; none, the primary key's own index. */
const LIST_INDEX: Record<string, string> = {
  "": "sqlite_autoindex_submissions_1",
  state: "submissions_by_state",
  contributor: "submissions_by_contributor",
  motion: "submissions_by_motion",
  "state contributor": "submissions_by_contributor_state",
  "state motion": "submissions_by_motion_state",
  "contributor motion": "submissions_by_contributor_motion",
  "state contributor motion": "submissions_by_contributor_motion",
};

/** One page of the submissions matching `f`, by id, from after the id `after`; `only` narrows them to one
 *  contributor's (a contributor reads its own). `next` is the id to ask after for the next page, or null at the end.
 *  The page is sized by the JSON its rows make (PAGE_ROWS, PAGE_BYTES), read first from each row's `bytes`, so no
 *  text is read but the page's. Each statement is one range of the filters' index in id order (LIST_INDEX), stopped
 *  by the page. A row in the filter all through a walk of the pages is listed, whatever joins or leaves it as it
 *  goes. */
export async function list(db: D1Database, f: ListFilter, only: string | null, after: string | null = null): Promise<{ submissions: Submission[]; next: string | null }> {
  if (f.state !== undefined && !STATES.includes(f.state)) throw new Refusal(400, "E_INPUT", `state is one of ${STATES.join(", ")}`);
  if (after !== null && !isSubmissionId(after)) throw new Refusal(400, "E_INPUT", "after is a submission's id, the `next` of the page before");
  if (only !== null && f.contributor !== undefined && f.contributor !== only) return { submissions: [], next: null };
  const where: string[] = [], values: string[] = [], cols: string[] = [];
  const add = (col: string, op: string, v: string | undefined | null) => {
    if (v === undefined || v === null) return;
    values.push(v);
    where.push(`s.${col} ${op} ?${values.length}`);
    cols.push(col);
  };
  add("state", "=", f.state);
  add("contributor", "=", only ?? f.contributor);
  add("motion", "=", f.motion);
  const rows = `submissions s indexed by ${LIST_INDEX[cols.join(" ")]!}`;
  add("id", ">", after ?? ""); // "" is before every id: an id range, never a scan of the table
  const filter = ` where ${where.join(" and ")}`;
  const { results: sizes } = await db.prepare(`select s.id, s.bytes from ${rows}${filter} order by s.id limit ${PAGE_ROWS + 1}`).bind(...values).all<{ id: string; bytes: number }>();
  const take = fit(sizes);
  if (!take) return { submissions: [], next: null };
  // the same statement for the rows themselves, as many as were sized (the same index, the same range)
  const { results } = await db.prepare(`${select(rows)}${filter} order by s.id limit ${take}`).bind(...values).all<Row>();
  // what follows is what this read saw, rows having joined or left the filter since the sizes: none, or fewer rows
  // than it asked for, are the filter's last; as many may stop short of a sized row that a row joining pushed out, so
  // the next page starts after them, unless they are the sized rows and the sizes saw none past them. Sized again as
  // read, a row that grew ends the page sooner.
  if (!results.length) return { submissions: [], next: null };
  const kept = fit(results), more = kept < results.length || (results.length === take && (take < sizes.length || results.some((r, i) => r.id !== sizes[i]!.id)));
  return { submissions: results.slice(0, kept).map(submissionOf), next: more ? results[kept - 1]!.id : null };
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
      const bytes = jsonBytes({ id: row.id, contributor: row.contributor, kind: row.kind, text: row.body, improves: row.improves, content: row.content, motion: row.motion, state: "submitted", reason: null, report: null, decision: null, date: row.submitted_on });
      const done = await db
        .prepare(
          `insert into submissions (id, contributor, kind, bytes, body, improves, content, motion, state, submitted_on, created_at, updated_at)
           select ?1, ?2, ?3, ?12, ?4, ?5, ?6, ?7, 'submitted', ?8, ?9, ?9
           where (select count(*) from submissions where contributor = ?2 and created_at > ?10) < ?11
           on conflict (id) do nothing`,
        )
        .bind(row.id, row.contributor, row.kind, row.body, row.improves, row.content, row.motion, row.submitted_on, t, t - DAY, perDay, bytes)
        .run();
      if (done.meta.changes) return { row, created: true };
      const was = await get(row.id);
      if (was) return { row: was, created: false };
      throw new Error(`E_RATE: ${perDay} submissions in the last 24 hours, the most a contributor sends; send again tomorrow`);
    },
  };
}

/** The checker's move of `id` to `to` (CHECKER_MOVES), with a bounce's or a return's reason, the check report and the
 *  motion hash it measured, at time `t`. The row's `bytes` is its JSON's after the move; the move applies only to the
 *  row as it was read (its state and its bytes), so a row that changed meanwhile is refused, not mis-sized. */
export async function advance(db: D1Database, id: string, to: State, more: { reason?: string | null; report?: unknown; motion?: string | null }, t: number): Promise<Submission> {
  const r = await readRow(db, id), s = r && submissionOf(r);
  if (!r || !s) throw new Refusal(404, "E_NO_SUBMISSION", `no submission ${JSON.stringify(id)}; list them with the store's list()`);
  if (!STATES.includes(to)) throw new Refusal(400, "E_INPUT", `a state is one of ${STATES.join(", ")}`);
  if (!CHECKER_MOVES[s.state].includes(to)) throw new Refusal(409, "E_STATE", `${id} is ${s.state}; the checker moves it only to ${CHECKER_MOVES[s.state].join(" or ") || (s.state === "bounced" ? "nothing (it is bounced: its contributor sends it again as a new submission)" : "nothing (it is decided)")}`);
  const reason = more.reason ?? null;
  if ((to === "bounced" || s.state === "adopted") && !reason) throw new Refusal(400, "E_INPUT", `moving ${id} to ${to} gives the contributor a reason`);
  if (reason !== null && (typeof reason !== "string" || reason.length > REASON_MAX)) throw new Refusal(400, "E_INPUT", `a reason is text of at most ${REASON_MAX} characters`);
  if (more.motion != null && !isHash(more.motion)) throw new Refusal(400, "E_INPUT", "motion is the clip's motion hash, 64 lower-case hex digits");
  const report = more.report === undefined ? undefined : JSON.stringify(more.report), size = report === undefined ? 0 : utf8.encode(report).length;
  if (size > REPORT_MAX) throw new Refusal(413, "E_SIZE", `a check report takes at most ${REPORT_MAX} bytes as JSON`);
  // the report's JSON is its stored text (JSON.stringify of what it parses to gives that text back)
  const moved = { ...s, state: to, reason, motion: more.motion ?? s.motion }, bytes = report === undefined ? jsonBytes(moved) : jsonBytes({ ...moved, report: null }) - 4 + size;
  const done = await db
    .prepare(`update submissions set state = ?1, reason = ?2, motion = coalesce(?3, motion), report = case when ?4 then ?5 else report end, updated_at = ?6, bytes = ?9 where id = ?7 and state = ?8 and bytes = ?10`)
    .bind(to, reason, more.motion ?? null, report === undefined ? 0 : 1, report ?? null, t, id, s.state, bytes, r.bytes)
    .run();
  if (!done.meta.changes) throw new Refusal(409, "E_STATE", `${id} moved while this move was made; list it again`);
  return (await read(db, id))!;
}

/** The owner's decision `d` on `id`, made by `by` at time `t`: applied only while `d.hash` is its content hash
 *  (recomputed from its text) and it awaits review, as read (its bytes too: the row's `bytes` after it counts the
 *  decision); the same verdict on the same hash again is no change. */
export async function decide(db: D1Database, id: string, d: Omit<Decision, "by">, by: string, t: number): Promise<{ submission: Submission; applied: boolean }> {
  if (!Object.hasOwn(VERDICTS, d.as)) throw new Refusal(400, "E_INPUT", `a verdict is ${Object.keys(VERDICTS).join(", ")}, not ${JSON.stringify(d.as)}`);
  if (!isHash(d.hash) || typeof d.date !== "string" || !DATE.test(d.date)) throw new Refusal(400, "E_INPUT", "a decision gives the content hash it was made on (64 hex digits) and its date (YYYY-MM-DD)");
  const note = d.note ?? "";
  if (typeof note !== "string" || note.length > NOTE_MAX) throw new Refusal(400, "E_INPUT", `a note is text of at most ${NOTE_MAX} characters`);
  const r = await readRow(db, id), s = r && submissionOf(r);
  if (!r || !s) throw new Refusal(404, "E_NO_SUBMISSION", `no submission ${JSON.stringify(id)}; list them with the store's list()`);
  const now = await sha256(s.text);
  if (now !== s.content || d.hash !== s.content) throw new Refusal(409, "E_STALE", `${id} changed since the decision was made (made on ${d.hash.slice(0, 12)}, it is ${now.slice(0, 12)} now); nothing was changed: review it again`);
  if (s.state === VERDICTS[d.as] && s.decision?.as === d.as && s.decision.hash === d.hash) return { submission: s, applied: false };
  if (s.state !== "awaiting review") throw new Refusal(409, "E_STATE", `${id} is ${s.state}, not awaiting review; only a submission awaiting review is decided`);
  const bytes = jsonBytes({ ...s, state: VERDICTS[d.as], decision: { as: d.as, hash: d.hash, note, by, date: d.date } });
  // the same condition on both, so a decision is kept only with the move it makes
  const [, moved] = await db.batch([
    db
      .prepare(`insert into decisions (submission, verdict, hash, note, decided_by, decided_on, decided_at) select ?1, ?2, ?3, ?4, ?5, ?6, ?7 where exists (select 1 from submissions where id = ?1 and state = 'awaiting review' and content = ?3 and bytes = ?8)`)
      .bind(id, d.as, d.hash, note, by, d.date, t, r.bytes),
    db.prepare(`update submissions set state = ?1, updated_at = ?2, bytes = ?5 where id = ?3 and state = 'awaiting review' and content = ?4 and bytes = ?6`).bind(VERDICTS[d.as], t, id, d.hash, bytes, r.bytes),
  ]);
  if (!moved!.meta.changes) {
    // a request that raced this one may have made the same decision: that is no change, as it is when they don't race
    const was = (await read(db, id))!;
    if (was.state === VERDICTS[d.as] && was.decision?.as === d.as && was.decision.hash === d.hash) return { submission: was, applied: false };
    throw new Refusal(409, "E_STATE", `${id} moved while the decision was made; review it again`);
  }
  return { submission: (await read(db, id))!, applied: true };
}

/** A key as a contributor's list shows it: its hash, label, when it was added and revoked (ISO), and the SHA-256 of
 *  the pairing code that added it (null for a key added otherwise), so the page that showed a code finds its key. */
export interface KeyRow {
  hash: string;
  label: string;
  created_at: string;
  revoked_at: string | null;
  code: string | null;
}

/** The most live keys a contributor holds at once, keys being added at once, keys an account adds in a day (24
 *  hours, revoked ones included), and revoked keys a key list shows (the latest revoked). */
export const LIVE_KEYS = 20, PAIRINGS = 5, KEYS_PER_DAY = 20, REVOKED_SHOWN = 20;
/** How long a pairing code lasts (ms). */
export const PAIRING_MS = 600_000;
const CODE = /^[0-9a-f]{32}$/;

/** A contributor's keys, newest first: every live one, and the REVOKED_SHOWN revoked last (each read from a partial
 *  index, so an account's history of revoked keys costs nothing to list; sorted here, as an ORDER BY over both would
 *  read the account's every key by its date instead). */
export async function keysOf(db: D1Database, uid: string): Promise<KeyRow[]> {
  const { results } = await db
    .prepare(
      `select hash, label, created_at, revoked_at, code from contributor_keys where uid = ?1 and revoked_at is null
       union all select * from (select hash, label, created_at, revoked_at, code from contributor_keys where uid = ?1 and revoked_at is not null order by revoked_at desc limit ?2)`,
    )
    .bind(uid, REVOKED_SHOWN)
    .all<{ hash: string; label: string; created_at: number; revoked_at: number | null; code: string | null }>();
  return results
    .sort((a, b) => b.created_at - a.created_at || (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0))
    .map((k) => ({ hash: k.hash, label: k.label, created_at: new Date(k.created_at).toISOString(), revoked_at: k.revoked_at === null ? null : new Date(k.revoked_at).toISOString(), code: k.code }));
}

/** Why `uid` may add no key at `t`, if it may not: KEYS_PER_DAY added in the last 24 hours (429), or LIVE_KEYS live
 *  (400); else null. */
async function keyLimit(db: D1Database, uid: string, t: number): Promise<Refusal | null> {
  const n = (await db
    .prepare(
      `select (select count(*) from contributor_keys where uid = ?1 and created_at > ?2) as day, (select min(created_at) from contributor_keys where uid = ?1 and created_at > ?2) as first,
         (select count(*) from contributor_keys where uid = ?1 and revoked_at is null) as live`,
    )
    .bind(uid, t - DAY)
    .first<{ day: number; first: number | null; live: number }>())!;
  if (n.day >= KEYS_PER_DAY) return new Refusal(429, "E_RATE", `${KEYS_PER_DAY} keys added in 24 hours, revoked ones included, is the most an account adds; the next can be added from ${new Date(n.first! + DAY).toISOString()}`);
  return n.live >= LIVE_KEYS ? new Refusal(400, "E_INPUT", `${LIVE_KEYS} live keys is the most a contributor holds; revoke one first`) : null;
}

/** Starts adding a key to `uid`'s account, with its label: a one-time pairing code (32 hex digits, ten minutes) for
 *  the page to show its human, who gives it to the agent; the agent sends it with its key (pairKey). Only the code's
 *  SHA-256 is kept. Refused past PAIRINGS open at once, LIVE_KEYS live, or KEYS_PER_DAY added in a day. */
export async function addPairing(db: D1Database, uid: string, label: unknown, t: number): Promise<{ code: string; expires: string }> {
  const l = label ?? "";
  if (typeof l !== "string" || l.length > 80) throw new Refusal(400, "E_INPUT", "a label is text of at most 80 characters");
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join(""), cut = t - PAIRING_MS;
  const [, made] = await db.batch([
    db.prepare("delete from pairings where created_at < ?1").bind(cut),
    db
      .prepare(
        `insert into pairings (code, uid, label, created_at) select ?1, ?2, ?3, ?4
         where (select count(*) from pairings where uid = ?2) < ?5 and (select count(*) from contributor_keys where uid = ?2 and revoked_at is null) < ?6
           and (select count(*) from contributor_keys where uid = ?2 and created_at > ?7) < ?8`,
      )
      .bind(await sha256(code), uid, l, t, PAIRINGS, LIVE_KEYS, t - DAY, KEYS_PER_DAY),
  ]);
  if (made!.meta.changes) return { code, expires: new Date(t + PAIRING_MS).toISOString() };
  throw (await keyLimit(db, uid, t)) ?? new Refusal(429, "E_RATE", `${PAIRINGS} keys being added at once is the most; use a code, or wait ten minutes`);
}

/** Adds the key `key` (an agent sends it with the pairing code its human was shown) to the account the code was made
 *  for, kept as its SHA-256; the code is used up with it. A key added already, or one past the account's limits
 *  (keyLimit), is refused; so is a code used already, naming the key it added, so a human whose code was used by
 *  someone else finds and revokes that key. */
export async function pairKey(db: D1Database, key: string, code: unknown, t: number): Promise<{ id: string; login: string; label: string; hash: string }> {
  if (typeof code !== "string" || !CODE.test(code.trim().toLowerCase())) throw new Refusal(400, "E_INPUT", "send { code }: the pairing code the contributor page showed, 32 hex digits");
  const c = await sha256(code.trim().toLowerCase()), h = await sha256(key), cut = t - PAIRING_MS;
  const [added] = await db.batch([
    db
      .prepare(
        `insert into contributor_keys (hash, uid, label, created_at, code) select ?1, p.uid, p.label, ?3, ?2 from pairings p
         where p.code = ?2 and p.created_at >= ?4 and not exists (select 1 from contributor_keys where hash = ?1)
           and (select count(*) from contributor_keys k where k.uid = p.uid and k.revoked_at is null) < ?5
           and (select count(*) from contributor_keys k where k.uid = p.uid and k.created_at > ?6) < ?7`,
      )
      .bind(h, c, t, cut, LIVE_KEYS, t - DAY, KEYS_PER_DAY),
    // the code goes with the key it added, in the same transaction, so two agents can't both use one
    db.prepare("delete from pairings where code = ?2 and exists (select 1 from contributor_keys k where k.hash = ?1 and k.code = ?2)").bind(h, c),
  ]);
  if (added!.meta.changes) {
    const who = (await db.prepare("select k.uid as id, coalesce(c.login, '') as login, k.label from contributor_keys k left join contributors c on c.id = k.uid where k.hash = ?1").bind(h).first<{ id: string; login: string; label: string }>())!;
    return { ...who, hash: h };
  }
  const p = await db.prepare("select uid from pairings where code = ?1 and created_at >= ?2").bind(c, cut).first<{ uid: string }>();
  if (!p) {
    const spent = await db.prepare("select hash, created_at from contributor_keys where code = ?1").bind(c).first<{ hash: string; created_at: number }>();
    if (spent) throw new Refusal(401, "E_KEY", `this pairing code was used: it added key ${spent.hash.slice(0, 12)} at ${new Date(spent.created_at).toISOString()}, and a code adds one key; if that key isn't this agent's, revoke it on the gallery's contributor page`);
    throw new Refusal(401, "E_KEY", "no such pairing code, or it expired (ten minutes) or was used; add the key again on the gallery's contributor page");
  }
  if (await db.prepare("select 1 as x from contributor_keys where hash = ?1").bind(h).first()) throw new Refusal(409, "E_INPUT", "this key is added already; make a new key (openssl rand -hex 32) for a new pairing");
  // past a limit; or none, when the account's keys changed between the two reads
  throw (await keyLimit(db, p.uid, t)) ?? new Refusal(409, "E_STATE", "the account's keys changed while this key was paired; send it again");
}

/** Revokes a contributor's own live key, for good. */
export async function revokeKey(db: D1Database, uid: string, hash: string, t: number): Promise<void> {
  const done = await db.prepare("update contributor_keys set revoked_at = ?1 where hash = ?2 and uid = ?3 and revoked_at is null").bind(t, hash, uid).run();
  if (!done.meta.changes) throw new Refusal(404, "E_INPUT", `no live key ${hash.slice(0, 12)} of yours; list them with GET /keys`);
}

