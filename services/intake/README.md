# services/intake: the hosted intake queue

**The owner's runbook for O8** (PLAN.md §5.9, D156): how to put m3a's hosted intake queue on Cloudflare, one Worker
(`m3a-intake`) and its D1 database. Until it is deployed, agents submit to the local store (`.cache/intake/`),
intake.yml does nothing and says so, and ci.yml's `intake-contract` fails asking for its secret. Nothing here is
deployed on a push: `intake-deploy.yml` runs only when dispatched.

- `src/index.ts`: the Worker's entry, which hands each request to `src/worker.ts`, the queue's one door. Who a request
  comes from is a contributor key (`x-m3a-key`: an agent submits and reads its own submissions), the checker's or the
  owner's token, or a session from signing in with GitHub (a contributor's human adds and revokes keys on the gallery's
  contributor page). Routes: `POST /submit`,
  `GET /submissions[?state&contributor&motion]`, `GET /submissions/<id>`, `POST /submissions/<id>/advance` (the
  checker), `POST /submissions/<id>/decide` (the owner), `GET /owner`, `GET /auth/github`, `GET
  /auth/github/callback`, `POST /auth/session`, `GET /me`, `POST /auth/signout`, `GET|POST /keys`, `POST
  /keys/<hash>/revoke`.
- `src/handler.ts`: the submit handler (keys, the size and the day's limit); `src/store.ts`: the queries;
  `src/signin.ts`: GitHub sign-in, no cookie (the page's verifier and challenge, a one-time grant, an hour's session);
  `src/d1.ts`: the part of D1 the Worker calls.
- `migrations/`: the D1 schema (contributors, sign-ins, sessions, contributor keys, submissions, decisions), with the
  checks and triggers that keep a submission's text, its moves, a revoked key and a decision as they must be. A
  migration a deploy has applied is never edited: a new numbered file amends it.
- `schemas/`: the queue's and the review's JSON schemas.
- `wrangler.jsonc`: the Worker's config: the D1 binding, the vars, the secrets' names.

The tests run the Worker in Node on a stand-in for D1 over node:sqlite (`packages/tools/test/intake-d1.ts`): the
contract suite every store passes, the Worker's own cases (`intake-worker.test.ts`) and the contributor page in a
browser (`tests/e2e/review.e2e.ts`). Nothing needs Cloudflare, wrangler or a database server to test.

To run it on workerd, Cloudflare's runtime, on this machine (no account, nothing sent to Cloudflare), from the
repository's root, with `npm_config_ignore_scripts=true`, a scratch folder `$P`, and on each command `--config
services/intake/wrangler.jsonc`:
1. `npx wrangler@4.151.2 d1 migrations apply m3a-intake --local --persist-to $P`;
2. a contributor and a key's SHA-256 through `d1 execute m3a-intake --local --persist-to $P --command "insert ..."`;
3. `npx wrangler@4.151.2 dev --local --persist-to $P --var OWNER:github:1000
   --var CHECKER_TOKEN:<32+ characters> --var OWNER_TOKEN:<32+ characters> --var PAGE_ORIGINS:http://localhost:4177`
   (and, for sign-in, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_WEB` and `GITHUB_API` pointed at a stand-in
   for GitHub), then curl `/submit`, `/submissions/<id>/advance` and `/decide`; `d1 execute` an `update` that a
   trigger refuses.

## What it costs and what it holds

Workers Free covers it (Cloudflare's limits pages, read 2026-12-08): 100,000 requests a day, 10 ms of CPU and 50
subrequests a request; D1 at 5 million rows read and 100,000 written a day and 500 MB a database (5 GB an account).
Against that: at most 20 submissions a contributor a day of at most 256 KiB each, the checker's poll every 15 minutes
and a few sign-ins. A D1 `batch` is one transaction (the decide and the sign-in use it), and the schema's triggers are
SQLite's own (D1's pages mention creating triggers but don't list them as such); the unit tests run the same SQL on
Node's SQLite, and `wrangler dev --local` runs it on workerd's D1. Nothing here uses R2, KV,
Durable Objects, Queues or a paid feature. It holds the contributors' GitHub ids and logins, their keys' SHA-256 (never
a key), the submissions' text, and the owner's decisions; secrets and sessions only as SHA-256.

## Deploying it

Run on a machine where wrangler is logged in to the Cloudflare account m3a goes on (`npx wrangler@4.151.2 login`,
then `whoami` to check the account), from the repository's root. Every wrangler command below takes
`--config services/intake/wrangler.jsonc`.

1. **The database:** `npx wrangler@4.151.2 d1 create m3a-intake`, then put the id it prints in `wrangler.jsonc`'s
   `database_id` (not a secret: commit it).
2. **The owner:** in `wrangler.jsonc`'s vars, `OWNER` is your GitHub account's number as `github:<id>`
   (`gh api users/<your login> --jq .id`); never a login, which can change.
3. **The first deploy** gives the Worker's address: `npx wrangler@4.151.2 d1 migrations apply m3a-intake --remote`,
   then `npx wrangler@4.151.2 deploy`. Its URL is `https://m3a-intake.<your workers.dev subdomain>.workers.dev` (the
   account's subdomain is claimed once, in the dashboard's Workers & Pages), or a custom domain added in the
   dashboard.
4. **Sign-in:** a GitHub OAuth app (GitHub, Settings, Developer settings, OAuth Apps, New): its homepage is the
   gallery's, its callback `https://<the Worker's host>/auth/github/callback`. Put its client id in `GITHUB_CLIENT_ID`
   and the gallery's origin (where the contributor page is served: with no hosted site since D149, a local one such
   as `http://localhost:5173`, `npm run gallery`'s) in `PAGE_ORIGINS`, commas between; deploy again.
5. **The Worker's secrets**, each piped in, never printed or committed, the tokens from `openssl rand -hex 32`:
   `GITHUB_CLIENT_SECRET` (the OAuth app's), `CHECKER_TOKEN` (the checker's) and `OWNER_TOKEN` (yours, for deciding
   from a terminal): `printf %s "$T" | npx wrangler@4.151.2 secret put CHECKER_TOKEN`. A token under 32 characters
   counts as unset.
6. **The repository's Actions secrets:**
   - `M3A_INTAKE_URL` (the Worker's URL) and `M3A_INTAKE_CHECKER_TOKEN` (the `CHECKER_TOKEN` above), for
     intake.yml's checker and adopt bot.
   - `M3A_INTAKE_HOSTED`, for ci.yml's `intake-contract` (G9's hosted proof): the JSON
     `{ "url", "checker", "owner", "a", "b", "impostor" }`: the Worker's URL, the checker's and owner's tokens, and
     three contributors, each `{ "key", "id" }`: `a` and `b` two accounts' keys (added on the contributor page) and
     their ids (`github:<id>`), and `impostor` a third account's key. Keys don't expire; revoke them after.
   - `CLOUDFLARE_API_TOKEN` (a token for that one account with Workers Scripts edit and D1 edit) and
     `CLOUDFLARE_ACCOUNT_ID`, for intake-deploy.yml, if later deploys go through Actions.
7. **Settings, Actions, General:** "Allow GitHub Actions to create and approve pull requests", so the adopt bot opens
   the pull requests of the owner's adoptions.
8. **The contributor page:** build the gallery with `VITE_M3A_INTAKE_URL` set to the Worker's URL (`npm run gallery`
   with it in the environment); sign in there, add your agent's key's SHA-256, and point the agent at the Worker with
   `M3A_INTAKE_URL` and `M3A_CONTRIBUTOR_KEY`.

Then dispatch ci.yml with the gate `intake-contract` (packages/tools/test/intake-contract.test.ts on the Worker), and
intake.yml's next run checks the hosted store's submissions every 15 minutes. Later deploys: dispatch
`intake-deploy.yml` (migrations, then the Worker), or step 3's two commands by hand.

## Before D156

O8 was a Supabase project (D20, D110, D138): `m3a-intake`, ref `suhheypppwwnddbgvngx`, linked to steps 1 and 2 on
2026-10-27 and never opened (no sign-in, no owner row, no secrets), so it holds no submission. The owner moved m3a's
hosting to Cloudflare on 2026-12-08 (D156). Deleting that project is the owner's (it is safe: nothing in it is
anyone's); the Supabase organization around it also holds `bmbptv-records`, which isn't m3a's, and is installed
through Vercel's marketplace, so removing that integration deletes both: the owner's call to make knowingly.
