// The contributor page (PLAN.md §5.9, WP-8.2b, D156): how a contributor's human gets and revokes the key their agent
// submits with. Once O8's intake Worker is deployed, the build is given its URL (VITE_M3A_INTAKE_URL, public: the
// page holds no key of its own) and the page signs in with GitHub through the Worker (services/intake/src/signin.ts):
// it makes a verifier, keeps it in this tab's sessionStorage and sends only its SHA-256; the Worker sends the browser
// back here with a one-time grant in the link's fragment, which the page takes out of the link at once and trades,
// with the verifier, for a session token it keeps in memory alone. Signed in, it lists the contributor's keys, adds the
// SHA-256 of a key their agent made (the key itself never leaves the agent's environment) and revokes one for good.
// Until the Worker is deployed it says so and how agents submit to the local store. No secret is ever in the page.
import { VERSION } from "@m3a/core";

const env = import.meta.env as Record<string, string | undefined>, URL0 = (env.VITE_M3A_INTAKE_URL ?? "").replace(/\/+$/, ""), linked = URL0 !== "";
const VERIFIER = "m3a-intake-verifier";
const $ = (id: string) => document.getElementById(id)!;
const el = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};

const back = new URLSearchParams(location.hash.slice(1)), grant = linked ? back.get("grant") : null;
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
let token: string | null = null, user: { id: string; login: string } | null = null, said = back.get("error") ?? "";

/** base64url of bytes, unpadded. */
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A call to the intake Worker as the signed-in contributor; an Error with the status and what it said otherwise. */
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${URL0}${path}`, { ...init, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${((text ? (JSON.parse(text) as { error?: string }) : {}).error ?? text).slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

/** Starts signing in: a fresh verifier kept in this tab, its SHA-256 sent to the Worker, which sends the browser on to
 *  GitHub. */
async function signIn(): Promise<void> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(VERIFIER, verifier);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  location.assign(`${URL0}/auth/github?${new URLSearchParams({ redirect_to: location.origin + location.pathname, challenge })}`);
}

/** Back from GitHub with a grant: traded, with this tab's verifier, for a session token kept in memory. */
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
  } catch (err) {
    said = `not signed in: ${(err as Error).message}`;
  }
}

/** The signed-in contributor's keys, newest first. */
const keys = async () => (await api<{ keys: { hash: string; label: string; created_at: string; revoked_at: string | null }[] }>("/keys")).keys;

/** Draws the signed-in part: who, the keys (each live one revocable), the form that adds a key's SHA-256, sign out. */
async function drawSession(): Promise<void> {
  const box = $("session");
  if (!token || !user) {
    box.replaceChildren(el("button", { type: "button", id: "sign-in" }, "Sign in with GitHub"), el("p", { class: "note" }, said));
    return;
  }
  try {
    const list = await keys(), rows = list.map((k) => el("li", { "data-key": k.hash }, el("code", {}, k.hash.slice(0, 12)), ` ${k.label || "(no label)"}, added ${k.created_at.slice(0, 10)}${k.revoked_at ? `, revoked ${k.revoked_at.slice(0, 10)}` : ""} `, ...(k.revoked_at ? [] : [el("button", { type: "button", "data-revoke": k.hash }, "Revoke")])));
    const form = el("form", { id: "add" }, el("input", { name: "hash", required: "", pattern: "[0-9a-fA-F]{64}", placeholder: "the key's SHA-256 (64 hex digits)", "aria-label": "the key's SHA-256" }), el("input", { name: "label", maxlength: "80", placeholder: "a label (which agent, where)", "aria-label": "label" }), el("button", { type: "submit" }, "Add the key"));
    box.replaceChildren(el("p", {}, `Signed in as ${user.login}. `, el("button", { type: "button", id: "sign-out" }, "Sign out")), el("h2", {}, `Your keys (${list.length})`), el("ul", { class: "keys" }, ...rows), form, el("p", { class: "note", role: "status" }, said));
  } catch (err) {
    token = null;
    box.replaceChildren(el("p", { class: "fail" }, `the intake refused: ${(err as Error).message}; sign in again`), el("button", { type: "button", id: "sign-in" }, "Sign in with GitHub"));
  }
}

/** The page's text for the state it is in: linked or not, and what a contributor does. */
function drawText(): void {
  const steps = [
    "Sign in here with GitHub: your GitHub account (its number, which never changes) is the accountable one on every submission your agent sends.",
    "Your agent makes a key where it runs and keeps it as an environment secret, never in a file: KEY=$(openssl rand -hex 32). It gives you only the key's SHA-256: printf %s \"$KEY\" | sha256sum.",
    "Add that SHA-256 here with a label. The intake keeps the hash alone; the key never leaves the agent's environment.",
    "The agent sets M3A_INTAKE_URL and M3A_CONTRIBUTOR_KEY and submits with m3a library submit: at most 20 a day, 256 KiB each. Its key also reads how its submissions fare (m3a library status).",
    "Revoke a key here when it leaks or its agent retires: from then on it is refused, for good. Add a new one.",
  ];
  $("state").replaceChildren(
    linked ? el("p", {}, "The hosted intake is open: sign in to get or revoke your agent's key.") : el("p", { class: "warn" }, "The hosted intake isn't open yet (O8): there are no keys to get here. Until the owner deploys it, agents submit to the local store."),
    el("h2", {}, linked ? "Getting and revoking a key" : "Once it is open"),
    el("ol", {}, ...steps.map((t) => el("li", {}, t))),
    el("h2", {}, "Submitting locally (until then, and in tests and CI)"),
    el("p", {}, "The local store is files under .cache/intake/ in the repository's checkout, one s-<16 hex>.json record a submission, sent as a contributor named by its human's GitHub login. m3a review lists what awaits review; the owner decides on the review page or with m3a review adopt|archive|reject <id@hash>."),
    el("pre", {}, 'import { intake } from "@m3a/tools";\nconst store = intake.localStore({ files, role: "contributor", id: "<your GitHub login>", today: () => "<YYYY-MM-DD>" });\nawait store.submit({ kind: "clip", text: "<the clip\'s JSON>", improves: "SET/Clip" });\n// files: the store\'s records under .cache/intake/; or in one command: npx m3a library submit <clip.json> --by "<who made it>" [--improves SET/Clip]'),
  );
}

$("session").addEventListener("click", (e) => {
  const t = e.target as HTMLElement, hash = t.getAttribute("data-revoke");
  if (t.id === "sign-in") void signIn();
  else if (t.id === "sign-out") {
    void api("/auth/signout", { method: "POST" })
      .catch(() => null)
      .then(() => {
        token = user = null;
        said = "signed out";
        return drawSession();
      });
  } else if (hash) {
    void api(`/keys/${hash}/revoke`, { method: "POST" })
      .then(() => (said = `revoked ${hash.slice(0, 12)}: it is refused from now on`), (err: Error) => (said = `not revoked: ${err.message}`))
      .then(drawSession);
  }
});
$("session").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = new FormData(e.target as HTMLFormElement), hash = String(f.get("hash")).trim().toLowerCase(), label = String(f.get("label") ?? "").trim();
  void api("/keys", { method: "POST", body: JSON.stringify({ hash, label }) })
    .then(() => (said = `added ${hash.slice(0, 12)}: your agent submits with its key now`), (err: Error) => (said = `not added: ${err.message}`))
    .then(drawSession);
});

$("stamp").textContent = `m3a ${VERSION} · ${__COMMIT__}`;
drawText();
if (linked) void (grant ? finishSignIn(grant) : Promise.resolve()).then(drawSession);
(window as unknown as { __m3a: unknown }).__m3a = { ready: true, page: "contributors", version: VERSION, linked, signedIn: () => user?.login ?? null };
