// The `hosted` IntakeStore backend (PLAN.md §5.9, O8, D156): the hosted intake queue, the Worker in
// services/intake/src/worker.ts on Cloudflare, over plain fetch. A contributor sends its key (`x-m3a-key`), which
// submits and reads its own submissions; the checker and the owner send their tokens (`authorization: Bearer`). The
// Worker holds every role, as the local store does; refusals come back as IntakeErrors from its "E_CODE: message".
import { motionOfText } from "./hash.ts";
import { IntakeError, VERDICTS, checkInput, type IntakeStore, type ListFilter, type Submission } from "./types.ts";

/** How the hosted store is reached: the Worker's URL; the caller's contributor key (a contributor) or token (the
 *  checker's, the owner's, or a signed-in session's; neither for anonymous); and the fetch to use. */
export interface HostedOptions {
  url: string;
  key?: string;
  token?: string;
  fetch?: typeof fetch;
}

const CODES = ["E_ROLE", "E_SIZE", "E_INPUT", "E_STATE", "E_STALE", "E_NO_SUBMISSION", "E_RATE", "E_KEY", "E_STORE"] as const;

/** A failed response as an IntakeError: the Worker's "E_CODE: message", else by HTTP status. */
async function refusal(res: Response): Promise<IntakeError> {
  const text = await res.text();
  let said = text.slice(0, 200);
  try {
    said = (JSON.parse(text) as { error?: string }).error ?? said;
  } catch {
    // not JSON: the status says it
  }
  const coded = /^(E_[A-Z_]+): (.*)$/s.exec(said);
  if (coded && (CODES as readonly string[]).includes(coded[1]!)) return new IntakeError(coded[1] as IntakeError["code"], coded[2]!);
  if (res.status === 401 || res.status === 403) return new IntakeError("E_ROLE", `the hosted store refused this role (${said}); use the key or token the role needs`);
  if (res.status === 413) return new IntakeError("E_SIZE", said);
  if (res.status === 429) return new IntakeError("E_RATE", said);
  return new IntakeError("E_STORE", `the hosted store answered ${res.status}: ${said}`);
}

/** The caller's headers: its key or its token. */
const headersOf = (o: HostedOptions): Record<string, string> => ({ "content-type": "application/json", ...(o.key ? { "x-m3a-key": o.key } : o.token ? { authorization: `Bearer ${o.token}` } : {}) });

/** A call to the Worker: its JSON answer, or null for a 404 when `missing` allows one; an IntakeError otherwise. */
async function call<T>(o: HostedOptions, path: string, init: RequestInit = {}, missing = false): Promise<T | null> {
  const f = o.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(`${o.url.replace(/\/+$/, "")}${path}`, { ...init, headers: headersOf(o) });
  } catch (err) {
    throw new IntakeError("E_STORE", `the hosted store can't be reached (${(err as Error).message}); check M3A_INTAKE_URL`);
  }
  if (missing && res.status === 404) return null;
  if (!res.ok) throw await refusal(res);
  return (await res.json()) as T;
}

/** The hosted IntakeStore as the caller `o` names. */
export function hostedStore(o: HostedOptions): IntakeStore {
  const post = <T>(path: string, body: unknown) => call<T>(o, path, { method: "POST", body: JSON.stringify(body) }) as Promise<T>;
  return {
    backend: "hosted",
    async submit(input) {
      checkInput(input);
      if (!o.key) throw new IntakeError("E_KEY", "submitting takes a contributor key: sign in once on the gallery's contributor page to add one (CONTRIBUTING.md)");
      return (await post<{ submission: Submission }>("/submit", { kind: input.kind, text: input.text, improves: input.improves ?? null, motion: motionOfText(input.kind, input.text) })).submission;
    },
    async get(id) {
      return (await call<{ submission: Submission }>(o, `/submissions/${encodeURIComponent(id)}`, {}, true))?.submission ?? null;
    },
    async list(fl: ListFilter = {}) {
      const q = new URLSearchParams(Object.entries(fl).filter(([, v]) => typeof v === "string") as [string, string][]);
      return (await call<{ submissions: Submission[] }>(o, `/submissions${q.size ? `?${q}` : ""}`))!.submissions;
    },
    async advance(id, to, more = {}) {
      return (await post<{ submission: Submission }>(`/submissions/${encodeURIComponent(id)}/advance`, { to, reason: more.reason ?? null, ...(more.report === undefined ? {} : { report: more.report }), ...(more.motion === undefined ? {} : { motion: more.motion }) })).submission;
    },
    async decide(id, d) {
      if (!Object.hasOwn(VERDICTS, d.as)) throw new IntakeError("E_INPUT", `a verdict is ${Object.keys(VERDICTS).join(", ")}, not ${JSON.stringify(d.as)}`);
      return post<{ submission: Submission; applied: boolean }>(`/submissions/${encodeURIComponent(id)}/decide`, { as: d.as, hash: d.hash, note: d.note, date: d.date });
    },
  };
}

/** The hosted store's owner, as the Worker names it (its OWNER, a GitHub numeric id `github:<id>`), read with the
 *  checker's or the owner's token: the adopt bot takes a decision only when it is this owner's. */
export async function hostedOwner(o: HostedOptions): Promise<string> {
  const r = await call<{ owner?: unknown }>(o, "/owner");
  if (typeof r?.owner !== "string") throw new IntakeError("E_STORE", "the hosted store names no owner (the Worker's OWNER var)");
  return r.owner;
}
