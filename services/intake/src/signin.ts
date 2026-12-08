// Signing in to the intake Worker with GitHub (PLAN.md §5.9, D156): how a contributor's human gets a session on the
// gallery's contributor page, to add and revoke the keys its agent submits with. No cookie: the page makes a verifier,
// keeps it in its own sessionStorage and sends only its SHA-256 (the challenge) with the sign-in; GitHub sends the
// browser back to the Worker, which names the account (its numeric id, which never changes, and its login) and sends
// the browser on to the page with a one-time grant in the link's fragment; the page trades the grant and its verifier
// for a session token it keeps in memory (an hour). So a grant that leaks is worth nothing without the browser that
// started the sign-in, the page is only ever one of PAGE_ORIGINS, and no token is ever in a link. Every secret is
// stored as its SHA-256. GitHub's token is used once, to read who signed in, and dropped.
import type { D1Database } from "./d1.ts";
import { sha256 } from "./handler.ts";
import { Refusal } from "./store.ts";

/** How long a sign-in may take, and how long a session lasts (ms). */
export const SIGNIN_MS = 600_000, SESSION_MS = 3_600_000;
/** The most sign-ins under way at once (each a row until it is used or expires). */
export const SIGNINS_MAX = 1000;

/** What signing in reads from the Worker's environment. */
export interface SigninEnv {
  DB: D1Database;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** The pages that may sign in here, comma-separated origins (https://example.org). */
  PAGE_ORIGINS?: string;
  /** GitHub's site and API (the real ones by default; tests give stand-ins). */
  GITHUB_WEB?: string;
  GITHUB_API?: string;
}

/** A session: whose it is. */
export interface Session {
  uid: string;
  login: string;
}

const B64URL43 = /^[A-Za-z0-9_-]{43}$/;

/** `bytes` as base64url, unpadded. */
export const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
/** 32 random bytes as base64url (43 characters): a state, a grant or a token. */
export const secret = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));
/** The PKCE challenge of a verifier: the base64url SHA-256 of its text. */
export const challengeOf = async (verifier: string): Promise<string> => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

/** The page origins sign-in sends back to. */
export const pageOrigins = (env: SigninEnv): string[] => (env.PAGE_ORIGINS ?? "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean);

/** Where a sign-in sends the browser back to, when it is one of PAGE_ORIGINS' pages (else null): its origin and path,
 *  never its query or fragment. */
function pageOf(env: SigninEnv, raw: string | null): string | null {
  let u: URL;
  try {
    u = new URL(raw ?? "");
  } catch {
    return null;
  }
  return pageOrigins(env).includes(u.origin) ? `${u.origin}${u.pathname}` : null;
}

const web = (env: SigninEnv) => (env.GITHUB_WEB ?? "https://github.com").replace(/\/+$/, ""), api = (env: SigninEnv) => (env.GITHUB_API ?? "https://api.github.com").replace(/\/+$/, "");
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

/** GET /auth/github?redirect_to=<page>&challenge=<S256 of the page's verifier>: starts a sign-in, sending the browser to
 *  GitHub with a fresh state. */
export async function start(req: Request, env: SigninEnv, now: number): Promise<Response> {
  const q = new URL(req.url).searchParams, page = pageOf(env, q.get("redirect_to")), challenge = q.get("challenge") ?? "";
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) throw new Refusal(503, "E_STORE", "signing in isn't set up here yet (the Worker's GitHub OAuth app, services/intake/README.md)");
  if (!page) throw new Refusal(400, "E_INPUT", "redirect_to is the contributor page this Worker serves (one of its PAGE_ORIGINS)");
  if (!B64URL43.test(challenge)) throw new Refusal(400, "E_INPUT", "challenge is the base64url SHA-256 of the page's verifier (43 characters)");
  const state = secret();
  await env.DB.prepare("delete from signins where created_at < ?1").bind(now - SIGNIN_MS).run();
  const made = await env.DB.prepare("insert into signins (state, challenge, redirect, created_at) select ?1, ?2, ?3, ?4 where (select count(*) from signins) < ?5")
    .bind(await sha256(state), challenge, page, now, SIGNINS_MAX)
    .run();
  if (!made.meta.changes) throw new Refusal(429, "E_RATE", "too many sign-ins under way; try again in ten minutes");
  const back = `${new URL(req.url).origin}/auth/github/callback`;
  return redirect(`${web(env)}/login/oauth/authorize?${new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: back, state, allow_signup: "true" })}`);
}

/** GET /auth/github/callback?code&state: GitHub's answer. Names the account, then sends the browser back to the page
 *  with a one-time grant (or with what went wrong). */
export async function callback(req: Request, env: SigninEnv, f: typeof fetch, now: number): Promise<Response> {
  const q = new URL(req.url).searchParams, state = q.get("state") ?? "";
  const row = state ? await env.DB.prepare("select state, redirect from signins where state = ?1 and created_at >= ?2 and uid is null").bind(await sha256(state), now - SIGNIN_MS).first<{ state: string; redirect: string }>() : null;
  if (!row) throw new Refusal(400, "E_KEY", "this sign-in expired or was used already; start again from the contributor page");
  const fail = async (why: string) => {
    await env.DB.prepare("delete from signins where state = ?1").bind(row.state).run();
    return redirect(`${row.redirect}#${new URLSearchParams({ error: why })}`);
  };
  if (q.get("error")) return fail(q.get("error") === "access_denied" ? "you declined the sign-in on GitHub" : `GitHub said: ${q.get("error_description") ?? q.get("error")}`.slice(0, 200));
  const code = q.get("code");
  if (!code) return fail("GitHub sent no code back; sign in again");
  const back = `${new URL(req.url).origin}/auth/github/callback`;
  const tok = await f(`${web(env)}/login/oauth/access_token`, { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: back }) })
    .then((r) => r.json() as Promise<{ access_token?: string }>)
    .catch(() => ({}) as { access_token?: string });
  if (!tok.access_token) return fail("GitHub didn't confirm the sign-in; sign in again");
  type GitHubUser = { id?: unknown; login?: unknown };
  const user: GitHubUser = await f(`${api(env)}/user`, { headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/vnd.github+json", "user-agent": "m3a-intake" } })
    .then((r) => (r.ok ? (r.json() as Promise<GitHubUser>) : {}))
    .catch(() => ({}));
  if (typeof user.id !== "number" || !Number.isSafeInteger(user.id) || typeof user.login !== "string") return fail("GitHub didn't say who signed in; sign in again");
  const uid = `github:${user.id}`, login = user.login.slice(0, 64), grant = secret();
  const [, named] = await env.DB.batch([
    env.DB.prepare("insert into contributors (id, login, seen_at) values (?1, ?2, ?3) on conflict (id) do update set login = excluded.login, seen_at = excluded.seen_at").bind(uid, login, now),
    env.DB.prepare("update signins set uid = ?1, login = ?2, grant_hash = ?3 where state = ?4 and uid is null").bind(uid, login, await sha256(grant), row.state),
  ]);
  if (!named!.meta.changes) return fail("this sign-in was used already; sign in again");
  return redirect(`${row.redirect}#${new URLSearchParams({ grant })}`);
}

/** POST /auth/session `{ grant, verifier }`: the page's grant and the verifier its challenge was made from, traded once
 *  for a session token (an hour). */
export async function session(body: { grant?: unknown; verifier?: unknown }, env: SigninEnv, now: number): Promise<{ token: string; user: { id: string; login: string }; expires: string }> {
  const { grant, verifier } = body;
  if (typeof grant !== "string" || typeof verifier !== "string" || verifier.length < 43 || verifier.length > 128) throw new Refusal(400, "E_INPUT", "send { grant, verifier }: the grant the sign-in sent back and the page's verifier");
  const h = await sha256(grant), row = await env.DB.prepare("select state, challenge, uid, login, created_at from signins where grant_hash = ?1").bind(h).first<{ state: string; challenge: string; uid: string; login: string; created_at: number }>();
  if (!row) throw new Refusal(401, "E_KEY", "this sign-in expired or was used already; sign in again");
  const used = await env.DB.prepare("delete from signins where state = ?1").bind(row.state).run(); // one try, right or wrong
  if (!used.meta.changes || row.created_at < now - SIGNIN_MS || (await challengeOf(verifier)) !== row.challenge) throw new Refusal(401, "E_KEY", "this sign-in expired or was started in another browser; sign in again");
  const token = secret(), expires = now + SESSION_MS;
  await env.DB.batch([
    env.DB.prepare("delete from sessions where expires_at < ?1").bind(now),
    env.DB.prepare("insert into sessions (token, uid, login, created_at, expires_at) values (?1, ?2, ?3, ?4, ?5)").bind(await sha256(token), row.uid, row.login, now, expires),
  ]);
  return { token, user: { id: row.uid, login: row.login }, expires: new Date(expires).toISOString() };
}

/** The live session a bearer token names, or null. */
export async function sessionOf(env: SigninEnv, token: string, now: number): Promise<Session | null> {
  return env.DB.prepare("select uid, login from sessions where token = ?1 and expires_at > ?2").bind(await sha256(token), now).first<Session>();
}

/** Ends the session a bearer token names. */
export async function signOut(env: SigninEnv, token: string): Promise<void> {
  await env.DB.prepare("delete from sessions where token = ?1").bind(await sha256(token)).run();
}
