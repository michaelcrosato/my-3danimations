// `node tools/intake/github-app.ts --worker <the Worker's URL> [--name <the app's name>] [--port <n>]` (D157): the
// hosted intake's sign-in app, registered from a manifest (GitHub's manifest flow), its client secret sent straight to
// the Worker's GITHUB_CLIENT_SECRET through wrangler, so no person and no session sees it. It serves one page on
// 127.0.0.1 whose button posts the manifest to GitHub; in a browser signed in to GitHub as the app's owner, "Create
// GitHub App" there sends the browser back here with a one-time code (good for an hour), which this trades (POST
// /app-manifests/{code}/conversions, which takes no token) for the app's credentials. It prints only what is public:
// the app's id, slug, client id (wrangler.jsonc's GITHUB_CLIENT_ID) and page. The client secret goes to wrangler's
// stdin and to ~/.config/m3a/github-app.env (folder 700, file 600: for a later Worker, a staging one say, whose
// callback is added to the app); the app's private key and webhook secret are dropped, never written. The app asks for
// no permissions and no events: it only names who signs in (services/intake/src/signin.ts reads GET /user once with
// the user's token). Run it from the repository's root where wrangler is logged in to the Worker's account. Exits 0
// once the secret is on the Worker (wrangler tried up to three times), 1 when something failed (and says why: an app
// made whose secret didn't reach the Worker is sent again from the file by hand), 2 on usage.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** The wrangler every intake command runs, pinned with the deploy workflow's (github-app.test.ts holds them together). */
export const WRANGLER = "wrangler@4.151.2";

/** Where the app's client secret is kept for a later Worker: the owner's alone (folder 700, file 600), never the
 *  repository, and not the file the owner loads into a shell (~/.config/m3a/intake.env). */
export const SECRET_FILE = join(homedir(), ".config", "m3a", "github-app.env");

/** The manifest GitHub registers the app from: public (any GitHub account may sign in), no permissions, no events, its
 *  webhook off, the Worker's callback the one place a sign-in may come back to, and this run's page the one GitHub
 *  returns the code to. */
export function appManifest(worker: string, port: number, name = "m3a intake") {
  const w = worker.replace(/\/+$/, "");
  return {
    name,
    url: "https://github.com/michaelcrosato/my-3danimations",
    description:
      "Sign-in for the my-3danimations clip intake: a contributor signs in to pair their agent's key. It asks for no permissions and reads only your public profile.",
    hook_attributes: { url: `${w}/`, active: false },
    redirect_url: `http://127.0.0.1:${port}/done`,
    callback_urls: [`${w}/auth/github/callback`],
    public: true,
    default_permissions: {},
    default_events: [],
    request_oauth_on_install: false,
    setup_on_update: false,
  };
}

/** Text made safe inside an HTML attribute or element. */
export const html = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The page whose one button posts the manifest to GitHub for the signed-in account, with this run's state. */
export function formPage(manifest: object, state: string): string {
  return [
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>m3a intake: its GitHub App</title>`,
    `<h1>The intake's GitHub App</h1>`,
    `<p>The button sends the app's manifest to GitHub. On GitHub's page, click "Create GitHub App": GitHub then sends this tab back here, and the app's client secret goes straight to the Worker.</p>`,
    `<form method="post" action="https://github.com/settings/apps/new?state=${html(state)}">`,
    `<input type="hidden" name="manifest" value="${html(JSON.stringify(manifest))}">`,
    `<button type="submit" id="register">Register the app on GitHub</button></form></html>`,
  ].join("\n");
}

/** What the conversion answers that this keeps or prints; the rest (the private key, the webhook secret) is dropped. */
type Converted = { id?: unknown; slug?: unknown; client_id?: unknown; client_secret?: unknown; html_url?: unknown; owner?: { login?: unknown } };

/** Sends the secret to the Worker's GITHUB_CLIENT_SECRET on wrangler's stdin: whether wrangler took it, and its lines
 *  that say so (wrangler never echoes a secret; a line that held it would be masked). */
function putSecret(secret: string): Promise<{ ok: boolean; said: string[] }> {
  return new Promise((done) => {
    const p = spawn("npx", ["--yes", WRANGLER, "secret", "put", "GITHUB_CLIENT_SECRET", "--config", "services/intake/wrangler.jsonc"], {
      env: { ...process.env, npm_config_ignore_scripts: "true", WRANGLER_SEND_METRICS: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    p.stdout.on("data", (d: Buffer) => (out += d.toString()));
    p.stderr.on("data", (d: Buffer) => (out += d.toString()));
    p.on("error", (e) => done({ ok: false, said: [e.message] }));
    p.on("close", (code) =>
      done({ ok: code === 0, said: out.split("\n").filter((l) => /success|error|✘/i.test(l)).map((l) => l.replaceAll(secret, "<the secret>").trim()) }),
    );
    p.stdin.end(secret);
  });
}

/** Trades GitHub's one-time code for the app, keeps and sends its secret, and says what came of it. */
async function convert(code: string): Promise<{ ok: boolean; said: string }> {
  const r = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "m3a-intake-setup" },
  }).catch((e: Error) => e);
  if (r instanceof Error) return { ok: false, said: `GitHub couldn't be reached: ${r.message}` };
  if (r.status !== 201) return { ok: false, said: `GitHub answered ${r.status} to the code (used already, over an hour old, or not this app's)` };
  const app = (await r.json()) as Converted;
  if (typeof app.client_id !== "string" || typeof app.client_secret !== "string" || !app.client_secret) return { ok: false, said: "GitHub's answer held no client id and secret" };
  console.log(JSON.stringify({ id: app.id, slug: app.slug, owner: app.owner?.login, client_id: app.client_id, html_url: app.html_url }));
  mkdirSync(dirname(SECRET_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(SECRET_FILE, `GITHUB_CLIENT_SECRET=${app.client_secret}\n`, { mode: 0o600, flag: "wx" });
  // three tries, 15 s apart: Cloudflare's API answered the secret's PUT with a 500 twice running on 2026-12-09
  let put: { ok: boolean; said: string[] } = { ok: false, said: [] };
  for (let n = 1; n <= 3 && !put.ok; n++) {
    if (n > 1) await new Promise((r) => setTimeout(r, 15_000));
    put = await putSecret(app.client_secret);
    for (const l of put.said) console.log(`  wrangler (try ${n} of 3): ${l}`);
  }
  return put.ok
    ? { ok: true, said: `The app ${String(app.slug)} is made, its client id is ${app.client_id}, and its secret is on the Worker. Put the client id in wrangler.jsonc's GITHUB_CLIENT_ID and deploy.` }
    : { ok: false, said: `The app ${String(app.slug)} is made, but wrangler didn't take its secret: send it again from ${SECRET_FILE}.` };
}

if (import.meta.main) {
  const argv = process.argv.slice(2), opt = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const worker = opt("--worker"), port = Number(opt("--port") ?? 5199), name = opt("--name") ?? "m3a intake";
  if (!worker || !/^https:\/\/[^/\s]+\/?$/.test(worker) || !Number.isInteger(port) || port < 1024 || port > 65535 || !name.trim()) {
    console.error("usage: node tools/intake/github-app.ts --worker https://<the Worker's host> [--name <the app's name>] [--port <1024 to 65535>]");
    process.exit(2);
  }
  if (existsSync(SECRET_FILE)) {
    console.error(`github-app: ${SECRET_FILE} holds an app's secret already; move it away first to make another app`);
    process.exit(2);
  }
  const state = randomBytes(16).toString("hex"), page = formPage(appManifest(worker, port, name), state);
  let outcome: { ok: boolean; said: string } | null = null, busy = false;
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    const send = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", ...headers });
      res.end(body);
    };
    if (u.pathname === "/") return send(200, page);
    if (u.pathname === "/finished" && outcome) {
      send(200, `<!doctype html><meta charset="utf-8"><title>m3a intake: ${outcome.ok ? "done" : "failed"}</title><p>${html(outcome.said)}</p>`);
      server.close();
      process.exitCode = outcome.ok ? 0 : 1;
      return;
    }
    const code = u.searchParams.get("code");
    if (u.pathname !== "/done" || busy || !code || u.searchParams.get("state") !== state) return send(400, "This isn't the answer this run asked GitHub for.");
    busy = true;
    void convert(code).then(
      (o) => ((outcome = o), console.log(`github-app: ${o.said}`), send(303, "", { location: "/finished" })),
      (e: Error) => ((outcome = { ok: false, said: `failed: ${e.message}` }), console.log(`github-app: ${outcome.said}`), send(303, "", { location: "/finished" })),
    );
  });
  server.listen(port, "127.0.0.1", () => console.log(`github-app: open http://127.0.0.1:${port}/ in a browser signed in to GitHub as the app's owner`));
  setTimeout(() => (console.error("github-app: no answer from GitHub in 30 minutes; nothing was made by this run"), process.exit(1)), 30 * 60_000).unref();
}
