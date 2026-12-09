// The `hosted` IntakeStore backend (PLAN.md §5.9, O8, D156): the hosted intake queue, the Worker in
// services/intake/src/worker.ts on Cloudflare, over plain fetch. A contributor sends its key (`x-m3a-key`), which
// submits and reads its own submissions; the checker and the owner send their tokens (`authorization: Bearer`). The
// Worker holds every role, as the local store does; refusals come back as IntakeErrors from its "E_CODE: message".
// No request follows a redirect (the Worker never answers one, and a key would go with it to another host), every
// answer is held to the shape the Worker gives (a list's pages to their keyset order, an empty last one ending it), and
// no refusal quotes the key or the token, whatever the server said: a 401 or 403 quotes only the Worker's own coded
// words, and any other answer is quoted with the key or token taken out, in any case and however it was escaped.
import { motionOfText } from "./hash.ts";
import { IntakeError, STATES, VERDICTS, checkInput, isHash, isSubmissionId, repositoryFile, type IntakeStore, type ListFilter, type State, type Submission } from "./types.ts";

/** How the hosted store is reached: the Worker's URL; the caller's contributor key (a contributor) or token (the
 *  checker's, the owner's, or a signed-in session's; neither for anonymous); the setting the key or token came from,
 *  as a refusal names it (M3A_CONTRIBUTOR_KEY for a key; M3A_INTAKE_OWNER_TOKEN or M3A_INTAKE_CHECKER_TOKEN for a
 *  token, "the token" when not given); and the fetch to use. */
export interface HostedOptions {
  url: string;
  key?: string;
  token?: string;
  setting?: string;
  fetch?: typeof fetch;
}

const CODES = ["E_ROLE", "E_SIZE", "E_INPUT", "E_STATE", "E_STALE", "E_NO_SUBMISSION", "E_RATE", "E_KEY", "E_STORE"] as const;

/** A contributor key's shape, as the Worker takes it: 32 or more visible ASCII characters, one line, no spaces. */
const KEY_SHAPE = /^[\x21-\x7e]{32,}$/;
/** A token's: one line of visible ASCII characters, what a header carries unchanged. */
const TOKEN_SHAPE = /^[\x21-\x7e]+$/;
const WRONG_URL = "check M3A_INTAKE_URL: it is the intake Worker's root URL";
/** The most pages a list follows: past every queue the Worker could hold, so only a server that never ends stops it. */
const MAX_PAGES = 100_000;

/** The setting the caller's key or token came from, as refusals name it. */
const settingOf = (o: HostedOptions): string => o.setting ?? (o.key ? "M3A_CONTRIBUTOR_KEY" : "the token");

/** An error's kind in a word (its cause's code, as ECONNREFUSED or UND_ERR_SOCKET, else its name), never its message:
 *  fetch's own words may quote a header, and so the key. */
function kindOf(err: unknown): string {
  const e = err as { cause?: { code?: unknown } | null; name?: unknown } | null | undefined;
  for (const k of [e?.cause?.code, e?.name]) if (typeof k === "string" && /^[A-Za-z][\w-]{0,40}$/.test(k)) return k;
  return "an error";
}

/** `text` with HTML's character references read back (&amp; &lt; &gt; &quot; &apos;, numbered ones), in one pass. */
function unescapeHtml(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (m, dec?: string, hex?: string, name?: string) => {
    if (name) return named[name.toLowerCase()]!;
    const n = dec ? Number(dec) : parseInt(hex!, 16);
    return n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
}

/** The shortest run of a key's or a token's characters that is redacted where it stands alone (an echo cut short),
 *  and how much of a server's text is read for it (a refusal quotes its first 200 characters). */
const RUN = 16, READ = 65_536;

/** `text` with the caller's key or token replaced by its setting's name, in any case: as itself, as JSON, a URL or
 *  HTML writes it (the text's character references read back first), and any run of RUN or more of its characters in
 *  a row (an echo cut short): a server that echoes the request (a wrong URL, a proxy) never gets it into a refusal. */
function redact(text: string, o: HostedOptions): string {
  const secret = o.key || o.token;
  if (!secret) return text;
  const mark = `<${settingOf(o)}>`, low = secret.toLowerCase(), run = Math.min(RUN, secret.length);
  let out = unescapeHtml(text.slice(0, READ));
  for (const form of new Set([secret, JSON.stringify(secret).slice(1, -1), encodeURIComponent(secret)])) out = out.replace(new RegExp(form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), mark);
  // each character in a run of `run` or more that the secret holds (the longest such run ending at each character,
  // counted along the secret's characters), then each stretch of them as one mark
  const hidden = new Uint8Array(out.length);
  let was = new Int32Array(low.length + 1), now = new Int32Array(low.length + 1);
  for (let i = 0; i < out.length; i++) {
    const ch = out[i]!.toLowerCase();
    let longest = 0;
    for (let j = 0; j < low.length; j++) longest = Math.max(longest, (now[j + 1] = ch === low[j] ? was[j]! + 1 : 0));
    if (longest >= run) hidden.fill(1, i - longest + 1, i + 1);
    [was, now] = [now, was];
  }
  let kept = "";
  for (let i = 0; i < out.length; i++) {
    if (!hidden[i]) kept += out[i]!;
    else if (i === 0 || !hidden[i - 1]) kept += mark;
  }
  return kept;
}

/** A failed response, its body `text`, as an IntakeError: the Worker's coded JSON refusal ({"error": "E_CODE:
 *  message"}), else by HTTP status; a 401 or 403 names the setting the key or token came from, and quotes nothing but
 *  the Worker's own words (another host's page may echo the request, the key with it). */
function refusal(status: number, text: string, o: HostedOptions): IntakeError {
  let error: string | null = null;
  try {
    const e = (JSON.parse(text) as { error?: unknown } | null)?.error;
    if (typeof e === "string") error = e;
  } catch {
    // not JSON: the status says it
  }
  const coded = error === null ? null : /^(E_[A-Z_]+): (.*)$/s.exec(error), role = status === 401 || status === 403, sent = (o.key || o.token) && role ? ` (sent as ${settingOf(o)})` : "";
  if (coded && (CODES as readonly string[]).includes(coded[1]!)) return new IntakeError(coded[1] as IntakeError["code"], `${redact(coded[2]!, o)}${sent}`);
  if (role) return new IntakeError("E_ROLE", `the hosted store refused this role (${status}, in words not the Worker's, so they aren't quoted)${sent}; use the key or token the role needs, and ${WRONG_URL}`);
  const said = redact(error ?? text, o).slice(0, 200);
  if (status === 413) return new IntakeError("E_SIZE", said);
  if (status === 429) return new IntakeError("E_RATE", said);
  return new IntakeError("E_STORE", `the hosted store answered ${status}: ${said}`);
}

/** The caller's headers: its key or its token. */
const headersOf = (o: HostedOptions): Record<string, string> => ({ "content-type": "application/json", ...(o.key ? { "x-m3a-key": o.key } : o.token ? { authorization: `Bearer ${o.token}` } : {}) });

/** A response's body as text; a body cut off (the connection dropped mid-answer) is E_STORE naming only the error's
 *  kind. */
async function bodyOf(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch (err) {
    throw new IntakeError("E_STORE", `the hosted store's answer broke off (${kindOf(err)}); send it again`);
  }
}

/** A call to the Worker: its JSON answer (an object), or null when `missing` allows the Worker's own "no submission";
 *  an IntakeError otherwise, naming neither the key nor the token. A redirect is refused, never followed. */
async function call<T>(o: HostedOptions, path: string, init: RequestInit = {}, missing = false): Promise<T | null> {
  const f = o.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(`${o.url.replace(/\/+$/, "")}${path}`, { ...init, redirect: "manual", headers: headersOf(o) });
  } catch (err) {
    throw new IntakeError("E_STORE", `the hosted store can't be reached (${kindOf(err)}); ${WRONG_URL}`);
  }
  // the Worker never redirects: a redirect is another host's page, and nothing (no key, no token) follows it there
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) throw new IntakeError("E_STORE", `the hosted store answered a redirect${res.status ? ` (${res.status})` : ""}, which the Worker never does, and it wasn't followed; ${WRONG_URL}`);
  const text = await bodyOf(res);
  if (!res.ok) {
    const no = refusal(res.status, text, o);
    if (missing && res.status === 404 && no.code === "E_NO_SUBMISSION") return null;
    if (res.status === 404 && no.code !== "E_NO_SUBMISSION") throw new IntakeError("E_STORE", `the hosted store has no ${path.split("?")[0]} (${res.status}); ${WRONG_URL}`);
    throw no;
  }
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new IntakeError("E_STORE", `the hosted store answered ${res.status} with no JSON; ${WRONG_URL}`);
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new IntakeError("E_STORE", `the hosted store answered ${res.status} with no JSON object; ${WRONG_URL}`);
  return v as T;
}

/** `v` when it has a submission's shape (its id, contributor, kind, text, content hash and state), else null. */
function asSubmission(v: unknown): Submission | null {
  const s = v as Partial<Record<keyof Submission, unknown>> | null;
  const ok = typeof s === "object" && s !== null && !Array.isArray(s) && isSubmissionId(s.id) && typeof s.contributor === "string" && (s.kind === "clip" || s.kind === "recipe") && typeof s.text === "string" && isHash(s.content) && STATES.includes(s.state as State);
  return ok ? (s as Submission) : null;
}

/** The submission an answer holds, or E_STORE naming the URL. */
function submissionIn(r: { submission?: unknown } | null): Submission {
  const s = asSubmission(r?.submission);
  if (!s) throw new IntakeError("E_STORE", `the hosted store's answer holds no submission; ${WRONG_URL}`);
  return s;
}

/** Refuses options no request can be made with: a key or a token of the wrong shape, named by its setting, never
 *  quoted; a URL with a query or a fragment (`?`, `#`), which would hide every path behind it. */
function checked(o: HostedOptions): HostedOptions {
  if (o.key !== undefined && o.key !== "" && !KEY_SHAPE.test(o.key)) throw new IntakeError("E_KEY", `${settingOf(o)} isn't a contributor key: one line of 32 or more visible ASCII characters, no spaces (make one with openssl rand -hex 32, then pair it on the gallery's contributor page)`);
  if (o.token !== undefined && o.token !== "" && !TOKEN_SHAPE.test(o.token)) throw new IntakeError("E_KEY", `${settingOf(o)} holds a character no token has: one line of visible ASCII characters, no spaces`);
  if (/[?#]/.test(o.url)) throw new IntakeError("E_STORE", "M3A_INTAKE_URL holds a query or a fragment (? or #): it is the intake Worker's root URL, with nothing after it");
  return o;
}

/** The hosted IntakeStore as the caller `o` names. */
export function hostedStore(opts: HostedOptions): IntakeStore {
  const o = checked(opts);
  const post = <T>(path: string, body: unknown) => call<T>(o, path, { method: "POST", body: JSON.stringify(body) });
  return {
    backend: "hosted",
    async submit(input) {
      checkInput(input);
      if (!o.key) throw new IntakeError("E_KEY", `submitting takes a contributor key: sign in once on the gallery's contributor page to add one (${repositoryFile("CONTRIBUTING.md")})`);
      return submissionIn(await post<{ submission?: unknown }>("/submit", { kind: input.kind, text: input.text, improves: input.improves ?? null, motion: motionOfText(input.kind, input.text) }));
    },
    async get(id) {
      const r = await call<{ submission?: unknown }>(o, `/submissions/${encodeURIComponent(id)}`, {}, true);
      return r === null ? null : submissionIn(r);
    },
    async list(fl: ListFilter = {}) {
      // the Worker answers a page at a time, by id: each page's ids rising past `after`, `next` its last one's while
      // more follow (null at the end); a page that breaks that (a proxy answering one page to every query) stops it
      const out: Submission[] = [];
      for (let after: string | null = null, pages = 1; ; pages++) {
        const q = new URLSearchParams(Object.entries(fl).filter(([, v]) => typeof v === "string") as [string, string][]);
        if (after) q.set("after", after);
        const page = (await call<{ submissions?: unknown; next?: unknown }>(o, `/submissions${q.size ? `?${q}` : ""}`))!;
        const rows = Array.isArray(page.submissions) ? page.submissions.map(asSubmission) : null;
        if (!rows || rows.some((s) => s === null) || (page.next !== null && typeof page.next !== "string")) throw new IntakeError("E_STORE", `the hosted store's list isn't one; ${WRONG_URL}`);
        let last = after;
        for (const s of rows as Submission[]) {
          if (last !== null && !(s.id > last)) throw new IntakeError("E_STORE", `the hosted store's page ${pages} lists ${s.id} after ${last}, out of the list's order; ${WRONG_URL}`);
          last = s.id;
        }
        if (page.next !== null && (!rows.length || page.next !== last)) throw new IntakeError("E_STORE", `the hosted store's page ${pages} names a next page that isn't after its last row; ${WRONG_URL}`);
        out.push(...(rows as Submission[]));
        if (page.next === null) return out;
        if (pages >= MAX_PAGES) throw new IntakeError("E_STORE", `the hosted store's list runs past ${MAX_PAGES} pages; ${WRONG_URL}`);
        after = page.next as string;
      }
    },
    async advance(id, to, more = {}) {
      return submissionIn(await post<{ submission?: unknown }>(`/submissions/${encodeURIComponent(id)}/advance`, { to, reason: more.reason ?? null, ...(more.report === undefined ? {} : { report: more.report }), ...(more.motion === undefined ? {} : { motion: more.motion }) }));
    },
    async decide(id, d) {
      if (!Object.hasOwn(VERDICTS, d.as)) throw new IntakeError("E_INPUT", `a verdict is ${Object.keys(VERDICTS).join(", ")}, not ${JSON.stringify(d.as)}`);
      const r = await post<{ submission?: unknown; applied?: unknown }>(`/submissions/${encodeURIComponent(id)}/decide`, { as: d.as, hash: d.hash, note: d.note, date: d.date });
      if (typeof r?.applied !== "boolean") throw new IntakeError("E_STORE", `the hosted store's answer says nothing of the decision; ${WRONG_URL}`);
      return { submission: submissionIn(r), applied: r.applied };
    },
  };
}

/** The hosted store's owner, as the Worker names it (its OWNER, a GitHub numeric id `github:<id>`), read with the
 *  checker's or the owner's token: the adopt bot takes a decision only when it is this owner's. */
export async function hostedOwner(opts: HostedOptions): Promise<string> {
  const r = await call<{ owner?: unknown }>(checked(opts), "/owner");
  if (typeof r?.owner !== "string") throw new IntakeError("E_STORE", `the hosted store's answer names no owner; ${WRONG_URL}`);
  return r.owner;
}
