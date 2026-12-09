// The contributor page (PLAN.md §5.9, WP-8.2b, D156): how a contributor's human gets and revokes the key their agent
// submits with. Once O8's intake Worker is deployed, the build is given its URL (VITE_M3A_INTAKE_URL, public: the
// page holds no key of its own) and the page signs in with GitHub through the Worker (services/intake/src/signin.ts):
// it makes a verifier, keeps it in this tab's sessionStorage and sends only its SHA-256; the Worker sends the browser
// back here with a one-time grant in the link's fragment, which the page takes out of the link at once and trades,
// with the verifier, for a session token it keeps in memory alone. Signed in, it lists the contributor's keys, gets a
// one-time pairing code that the agent sends with its key (so the key never reaches this page, and only who holds a key
// adds it) and revokes one for good. The code is a password for ten minutes, and the page says so: it marks the key
// the code added (the list names each key's code by its SHA-256), and the agent's second command (Node, which an m3a
// agent has) prints its own key's first 12 hex digits, so the human sees whether the code went to their agent. The
// code stays on screen until its key comes; signing out ends it on the Worker too. A key list that fails keeps the
// session (only the Worker's 401 ends it). What went wrong in a sign-in comes back as a fixed code, worded only in a
// tab that started a sign-in or finished one (until it signs out). Until the Worker is deployed it says so and how
// agents submit to the local store.
import { VERSION } from "@m3a/core";

const env = import.meta.env as Record<string, string | undefined>, URL0 = (env.VITE_M3A_INTAKE_URL ?? "").replace(/\/+$/, ""), linked = URL0 !== "";
/** This tab's sessionStorage: the verifier of the sign-in it started, and a mark that it finished one (until it signs
 *  out). */
const VERIFIER = "m3a-intake-verifier", SIGNED = "m3a-intake-signed-in";
const $ = (id: string) => document.getElementById(id)!;
const el = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};

/** What a sign-in that went wrong comes back with (`#error=<code>`): the page's own words for each code, looked up as
 *  the map's own keys (`constructor` or `__proto__` find nothing, so say what any unknown code says). */
const FAILED: Readonly<Record<string, string>> = {
  declined: "You declined the sign-in on GitHub; sign in again when you want to.",
  github: "GitHub didn't confirm the sign-in; sign in again.",
  expired: "The sign-in took over ten minutes on GitHub, so it lapsed; sign in again.",
  used: "That sign-in was used already (Back to GitHub after signing in, or a second tab); sign in again.",
};
const back = new URLSearchParams(location.hash.slice(1)), grant = linked ? back.get("grant") : null;
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
let token: string | null = null, user: { id: string; login: string } | null = null, said = "";
/** The pairing code this page got last: the code, until when it works, where the agent sends it, its SHA-256 (as the
 *  key list names the code that added each key) and whether its key has come. */
let pairing: { code: string; expires: string; pair: string; hash: string; added: boolean } | null = null;
// a failed sign-in's code, only in a tab that started a sign-in or finished one (Back to GitHub after signing in comes
// here as `used`); a link from anywhere else says nothing here
if (back.has("error") && (sessionStorage.getItem(VERIFIER) !== null || sessionStorage.getItem(SIGNED) !== null)) {
  sessionStorage.removeItem(VERIFIER);
  const why = back.get("error")!;
  said = Object.hasOwn(FAILED, why) ? FAILED[why]! : FAILED.github!;
}

/** base64url of bytes, unpadded. */
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** The SHA-256 of `s` (UTF-8), 64 lower-case hex digits. */
const sha256hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");

/** A call to the intake that failed: the HTTP status it answered (0: none came) and what went wrong. */
class Failed extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A call to the intake Worker as the signed-in contributor: its JSON; a Failed with the status and what it said
 *  otherwise (no answer, or one that isn't the Worker's JSON, included). */
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response, text: string;
  try {
    res = await fetch(`${URL0}${path}`, { ...init, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    text = await res.text();
  } catch (err) {
    throw new Failed(0, `the intake didn't answer (${(err as Error).message})`);
  }
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = undefined;
  }
  const error = (body as { error?: unknown } | null | undefined)?.error;
  if (!res.ok) throw new Failed(res.status, `${res.status}: ${typeof error === "string" ? error.slice(0, 200) : "an answer that isn't the intake's own"}`);
  if (body === undefined) throw new Failed(res.status, `${res.status}: an answer that isn't the intake's JSON`);
  return body as T;
}

/** Starts signing in: a fresh verifier kept in this tab, its SHA-256 sent to the Worker, which sends the browser on to
 *  GitHub. */
async function signIn(): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(VERIFIER, verifier);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  location.assign(`${URL0}/auth/github?${new URLSearchParams({ redirect_to: location.origin + location.pathname, challenge })}`);
}

/** Back from GitHub with a grant: traded, with this tab's verifier, for a session token kept in memory (and the tab
 *  marked as one that signed in). */
async function finishSignIn(g: string): Promise<void> {
  const verifier = sessionStorage.getItem(VERIFIER);
  sessionStorage.removeItem(VERIFIER);
  if (!verifier) {
    said = "this sign-in was started in another tab or browser; sign in again here";
    return;
  }
  try {
    const s = await api<{ token: string; user: { id: string; login: string } }>("/auth/session", { method: "POST", body: JSON.stringify({ grant: g, verifier }) });
    token = s.token;
    user = s.user;
    sessionStorage.setItem(SIGNED, "1");
  } catch (err) {
    said = `not signed in: ${(err as Error).message}`;
  }
}

/** A key as the list shows it: its SHA-256, label, when it was added and revoked, and the SHA-256 of the pairing code
 *  that added it (null: none). */
type Key = { hash: string; label: string; created_at: string; revoked_at: string | null; code: string | null };
/** The signed-in contributor's keys, newest first: every live one and the last ones revoked. */
async function keys(): Promise<Key[]> {
  const r = await api<{ keys?: unknown } | null>("/keys");
  if (!Array.isArray(r?.keys)) throw new Failed(200, "the intake's answer holds no list of keys");
  return r.keys as Key[];
}

/** The commands an agent runs where its key is: the first adds the key with `p.code` (the key from the environment,
 *  never typed here), the second prints the first 12 hex digits of the key's SHA-256, and nothing else, for the human
 *  to compare (in Node, which an m3a agent has: macOS has no sha256sum). */
const pairCommand = (p: { code: string; pair: string }) =>
  [
    `curl -sS -w '\\n' -X POST ${p.pair} -H "x-m3a-key: $M3A_CONTRIBUTOR_KEY" -H "content-type: application/json" -d '{"code":"${p.code}"}'`,
    `node -e 'console.log(require("crypto").createHash("sha256").update(process.env.M3A_CONTRIBUTOR_KEY.trim()).digest("hex").slice(0, 12))'`,
  ].join("\n");
/** What the page says when no key has come with code `p` yet: until when it works (passed, by this device's clock). */
const noKeyYet = (p: { expires: string }) =>
  Date.now() > Date.parse(p.expires)
    ? `No key came with this code, and it worked until ${p.expires.slice(11, 16)} UTC, which has passed by this device's clock: get a new code.`
    : `No key has come with this code yet. It works once, until ${p.expires.slice(11, 16)} UTC: tap again once your agent has run the commands.`;

/** The pairing code under way, until its key comes: the code, what it is, the agent's commands, the button that
 *  looks for its key. */
function codeShown(): HTMLElement[] {
  if (!pairing || pairing.added) return [];
  return [
    el("p", {}, `Your pairing code, good once until ${pairing.expires.slice(11, 16)} UTC: `, el("code", { id: "pairing-code" }, pairing.code)),
    el("p", { class: "warn" }, "This code is a password for ten minutes: give it to your agent alone. Whoever sends it first adds their key to your account."),
    el("p", {}, "Your agent runs these where its key is (M3A_CONTRIBUTOR_KEY, made with openssl rand -hex 32), within ten minutes. The first adds its key; the second prints the first 12 characters of the key's SHA-256. Once the key has come, the list marks the key your code added: it should begin with those 12 characters."),
    el("pre", { id: "pair-command" }, pairCommand(pairing)),
    el("button", { type: "button", id: "refresh" }, "It ran: show my keys"),
  ];
}

/** Draws the signed-in part: who, the keys (each live one revocable, the one the pairing code added marked), the
 *  pairing code under way, the form that gets one, sign out. `looking`: the human said the agent ran the commands. A
 *  list that fails keeps the session, unless the Worker answered 401 (it ended). */
async function drawSession(looking = false): Promise<void> {
  const box = $("session");
  if (!token || !user) {
    box.replaceChildren(el("button", { type: "button", id: "sign-in" }, "Sign in with GitHub"), el("p", { class: "note" }, said));
    return;
  }
  const who = el("p", {}, `Signed in as ${user.login}. `, el("button", { type: "button", id: "sign-out" }, "Sign out"));
  let list: Key[];
  try {
    list = await keys();
  } catch (err) {
    if (err instanceof Failed && err.status === 401) {
      token = user = pairing = null;
      said = `your session ended (${err.message}); sign in again`;
      return drawSession();
    }
    box.replaceChildren(
      who,
      el("p", { class: "fail", role: "status" }, `Your keys couldn't be listed: ${(err as Error).message}. You are still signed in: try again.`),
      el("button", { type: "button", id: "retry" }, "Try again"),
      ...codeShown(),
      ...(said ? [el("p", { class: "note" }, said)] : []),
    );
    return;
  }
  const p = pairing;
  if (p && !p.added && list.some((k) => k.code === p.hash)) {
    p.added = true;
    said = "";
  } else if (looking && p && !p.added) said = noKeyYet(p);
  const rows = list.map((k) => {
    const mine = p !== null && k.code === p.hash, prefix = k.hash.slice(0, 12);
    // the key the code added: live, what to check and do; revoked, only which it is
    const mark = k.revoked_at
      ? "The key your pairing code added (revoked). "
      : `The key your pairing code added: if your agent's second command didn't print ${prefix}, someone else used the code, so revoke this key. `;
    return el(
      "li",
      { "data-key": k.hash, ...(mine ? { "data-paired": "" } : {}) },
      el("code", {}, prefix),
      ` ${k.label || "(no label)"}, added ${k.created_at.slice(0, 10)}${k.revoked_at ? `, revoked ${k.revoked_at.slice(0, 10)}` : ""} `,
      ...(mine ? [el("strong", {}, mark)] : []),
      ...(k.revoked_at ? [] : [el("button", { type: "button", "data-revoke": k.hash }, "Revoke")]),
    );
  });
  const form = el("form", { id: "add" }, el("input", { name: "label", maxlength: "80", placeholder: "a label (which agent, where)", "aria-label": "label" }), el("button", { type: "submit" }, "Get a pairing code"));
  const live = list.filter((k) => !k.revoked_at).length;
  box.replaceChildren(who, el("h2", {}, `Your keys (${live} live)`), el("ul", { class: "keys" }, ...rows), ...codeShown(), form, el("p", { class: "note", role: "status" }, said));
}

/** The page's text for the state it is in: linked or not, and what a contributor does. */
function drawText(): void {
  const steps = [
    "Sign in here with GitHub: your GitHub account (its number, which never changes) is the accountable one on every submission your agent sends.",
    "Your agent makes a key where it runs and keeps it as the environment secret M3A_CONTRIBUTOR_KEY, never in a file: openssl rand -hex 32.",
    "Get a pairing code here, with a label. Your agent sends the code with its key, within ten minutes, by the commands shown: the intake keeps the key's SHA-256 under your account. The key never reaches this page, and a code works once. The code is a password until then: give it to your agent alone, and check that the key the list marks as your code's begins with the 12 characters your agent printed.",
    "The agent sets M3A_INTAKE_URL and M3A_CONTRIBUTOR_KEY and submits with m3a library submit: at most 20 a day, 256 KiB each. Its key also reads how its submissions fare (m3a library status).",
    "Revoke a key here when it leaks or its agent retires: from then on it is refused, for good. Add a new one (an account adds at most 20 keys a day, revoked ones included).",
  ];
  $("state").replaceChildren(
    linked ? el("p", {}, "The hosted intake is open: sign in to get or revoke your agent's key.") : el("p", { class: "warn" }, "This page isn't linked to the hosted intake: there are no keys to get here. Run it as CONTRIBUTING.md says (VITE_M3A_INTAKE_URL); without a key, agents submit to the local store."),
    el("h2", {}, linked ? "Getting and revoking a key" : "Once it is linked"),
    el("ol", {}, ...steps.map((t) => el("li", {}, t))),
    el("h2", {}, "Submitting locally (without a key, and in tests and CI)"),
    el("p", {}, "The local store is files under .cache/intake/ in the repository's checkout, one s-<16 hex>.json record a submission, sent as a contributor named by its human's GitHub login. m3a review lists what awaits review; the owner decides on the review page or with m3a review adopt|archive|reject <id@hash>."),
    el("pre", {}, 'import { intake } from "@m3a/tools";\nconst store = intake.localStore({ files, role: "contributor", id: "<your GitHub login>", today: () => "<YYYY-MM-DD>" });\nawait store.submit({ kind: "clip", text: "<the clip\'s JSON>", improves: "SET/Clip" });\n// files: the store\'s records under .cache/intake/; or in one command: npx m3a library submit <clip.json> --by "<who made it>" [--improves SET/Clip]'),
  );
}

$("session").addEventListener("click", (e) => {
  const t = e.target as HTMLElement, hash = t.getAttribute("data-revoke");
  if (t.id === "sign-in") void signIn();
  else if (t.id === "refresh") void drawSession(true);
  else if (t.id === "retry") void drawSession();
  else if (t.id === "sign-out") {
    // the Worker forgets the account's open pairing codes with the session; when it didn't answer, the page has let
    // go of its token all the same, so a code ends only with another session's sign-out, or its ten minutes
    void api("/auth/signout", { method: "POST" })
      .then(
        () => "signed out: a pairing code shown here no longer works",
        (err: Error) =>
          `signed out on this page, but the intake didn't confirm it (${err.message}): a pairing code you got here may still work until its ten minutes are up. To end it now, sign in and sign out again.`,
      )
      .then((s) => {
        token = user = pairing = null;
        sessionStorage.removeItem(SIGNED);
        said = s;
        return drawSession();
      });
  } else if (hash) {
    void api(`/keys/${hash}/revoke`, { method: "POST" })
      .then(() => (said = `revoked ${hash.slice(0, 12)}: it is refused from now on`), (err: Error) => (said = `not revoked: ${err.message}`))
      .then(() => drawSession());
  }
});
$("session").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(e.target as HTMLFormElement), label = String(f.get("label") ?? "").trim();
  void api<{ code: string; expires: string; pair: string }>("/keys", { method: "POST", body: JSON.stringify({ label }) })
    .then(
      async (p) => {
        pairing = { ...p, hash: await sha256hex(p.code.trim().toLowerCase()), added: false };
        said = "";
      },
      (err: Error) => (said = `no code: ${err.message}`),
    )
    .then(() => drawSession());
});

$("stamp").textContent = `m3a ${VERSION} · ${__COMMIT__}`;
drawText();
if (linked) void (grant ? finishSignIn(grant) : Promise.resolve()).then(() => drawSession());
(window as unknown as { __m3a: unknown }).__m3a = { ready: true, page: "contributors", version: VERSION, linked, signedIn: () => user?.login ?? null };
