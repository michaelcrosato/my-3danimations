# services/intake: the hosted intake queue

**The owner's runbook for O8** (PLAN.md §5.9, D156): how to put m3a's hosted intake queue on Cloudflare, one Worker
(`m3a-intake`) and its D1 database. Until it is deployed, agents submit to the local store (`.cache/intake/`),
intake.yml does nothing and says so, and ci.yml's `intake-contract` fails asking for its secret. Nothing here is
deployed on a push: `intake-deploy.yml` runs only when dispatched.

- `src/index.ts`: the Worker's entry, which hands each request to `src/worker.ts`, the queue's one door. Who a request
  comes from is a contributor key (`x-m3a-key`: an agent submits and reads its own submissions), the checker's or the
  owner's token (`authorization: Bearer`, 32 characters or more), or a session from signing in with GitHub (a
  contributor's human pairs and revokes keys on the gallery's contributor page). A contributor key is 32 or more
  visible ASCII characters, one line, no spaces (`openssl rand -hex 32` makes one). Every route that takes a key
  refuses any other in `x-m3a-key`, an empty one too, with 401 `E_KEY`: `/submit`, `/submissions` and the routes
  under it, `/owner`, `/me`, `/auth/signout`, and `/keys` and the routes under it, `/keys/pair` included; `GET /` and
  signing in (`GET /auth/github`, its callback, `POST /auth/session`) take none. A refusal is
  `{ error: "E_CODE: message" }` (a CORS preflight from a page outside `PAGE_ORIGINS` gets a bare 403). The routes:
  - the queue: `POST /submit` (a key: `{ kind, text, improves?, motion? }`; 201 `{ submission }`, or 200 with the
    one already there for the same text; 400 `E_INPUT` if `text` holds a raw control character, one below a space,
    other than tab, newline and carriage return); `GET /submissions[?state&contributor&motion&after]` (a key reads its
    own), which answers a page at a time, `{ submissions, next }`: rows in id order (ids compare as strings), each id
    after `after`, and `next` the page's last id while more may follow, else null, so pass `next` as `after` until it
    is null (the last page may then come empty); a page is at most 100 rows, and its JSON at most 524,288 bytes of
    UTF-8 unless it holds a single row (a row too large to share a page comes on one of its own); `GET /submissions/<id>`;
    `POST /submissions/<id>/advance` (the checker: `{ to, reason?, report?, motion? }`);
    `POST /submissions/<id>/decide` (the owner: `{ as, hash, note, date }`, `hash` the content it was decided on);
    `GET /owner` (the checker or the owner: `{ owner }`).
  - signing in: `GET /auth/github?redirect_to=<the page>&challenge=<its PKCE challenge>` goes to GitHub, whose
    callback, `GET /auth/github/callback`, goes back to the page with a one-time grant, or with `#error=` and a fixed
    code: `declined` (the human said no), `github` (GitHub answered something else), `expired` (the sign-in took over
    ten minutes) or `used` (its link was used already, as by Back); a state this Worker didn't sign answers 400
    `E_KEY`. `POST /auth/session` trades the grant and the page's verifier for an hour's session; `GET /me` says who
    it is; `POST /auth/signout` ends it and forgets the account's open pairing codes.
  - keys (a session, but for `/keys/pair`): `POST /keys` (`{ label? }`) answers 201 `{ code, expires, pair }`, a
    pairing code good once for ten minutes; `POST /keys/pair` (the agent: `{ code }` with its key in `x-m3a-key`, no
    session or token) answers 201 `{ key: { id, login, label, hash } }`, `hash` the key's SHA-256, and the key is
    then the account's; `GET /keys` answers `{ keys }`, every live key and the 20 revoked last, newest first, each
    `{ hash, label, created_at, revoked_at, code }`, `code` the SHA-256 of the pairing code that added it (trimmed and
    lowercased) or null; `POST /keys/<hash>/revoke` revokes one for good and answers as `GET /keys` does. An account
    adds at most 20 keys in any 24 hours, revoked ones included (past that, `POST /keys` and `/keys/pair` answer 429
    `E_RATE`), holds at most 20 live (400) and has at most 5 codes open at once (429).

  A pairing code is a password until it is used or its ten minutes are up: whoever sends it first with a key adds
  that key to the account. So the human hands it to their agent alone, and checks which key it added: the page lists
  each key by the first 12 hex of its SHA-256 and marks the one the code it showed added (`GET /keys` names each
  key's code), and of the two commands it gives the agent, the first pairs the key and the second, a line of Node (an
  m3a agent has Node; macOS has no `sha256sum`), prints the first 12 characters of the key's SHA-256 and nothing else
  (the pairing answer's `hash` starts with them), so the two must match. A code used already is refused with 401
  `E_KEY` naming the first 12 hex of the key it added and when: if that key isn't this agent's, revoke it on the
  contributor page.
- `src/handler.ts`: the submit handler (keys, the size and the day's limit); `src/store.ts`: the queries;
  `src/signin.ts`: GitHub sign-in, no cookie (the page's verifier and challenge; a signed state, so starting one
  touches no table; a one-time grant, an hour's session); `src/d1.ts`: the part of D1 the Worker calls.
- `migrations/`: the D1 schema (contributors, sign-ins, sessions, pairing codes, contributor keys, submissions,
  decisions), with the checks and seven triggers that keep a submission's text, its moves, a key, a revoked key and a
  decision as they must be. A migration a deploy has applied is never edited: a new numbered file amends it.
- `schemas/`: the queue's and the review's JSON schemas.
- `wrangler.jsonc`: the Worker's config: the D1 binding, the vars, the secrets' names.

The tests run the Worker in Node on a stand-in for D1 over node:sqlite (`packages/tools/test/intake-d1.ts`): the
contract suite every store passes, the Worker's own cases (`intake-worker.test.ts`) and the contributor page in a
browser (`tests/e2e/review.e2e.ts`). Nothing needs Cloudflare, wrangler or a database server to test.

## Running it on workerd

To run it on workerd, Cloudflare's runtime, on this machine (no account needed), from the repository's root, with
`npm_config_ignore_scripts=true WRANGLER_SEND_METRICS=false CLOUDFLARE_CF_FETCH_ENABLED=false` exported (so wrangler
sends no telemetry and fetches nothing from Cloudflare), a scratch folder `$P`, and on each command `--config
services/intake/wrangler.jsonc`:
1. `npx wrangler@4.151.2 d1 migrations apply m3a-intake --local --persist-to $P`;
2. a contributor and a key's SHA-256 (a key from `openssl rand -hex 32`) through `d1 execute m3a-intake --local
   --persist-to $P --command "insert ..."`;
3. `npx wrangler@4.151.2 dev --local --persist-to $P --var OWNER:github:1000
   --var CHECKER_TOKEN:<32+ characters> --var OWNER_TOKEN:<32+ characters> --var PAGE_ORIGINS:http://localhost:4177`
   (and, for sign-in, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_WEB` and `GITHUB_API` pointed at a stand-in
   for GitHub), then curl `/submit`, `/submissions?after=`, `/submissions/<id>/advance` and `/decide`, a sign-in,
   `POST /keys` and `/keys/pair`; `d1 execute` an `update` or `delete` that each trigger refuses.

## What it costs and what it holds

Workers Free covers it (Cloudflare's limits pages, read 2026-12-08): 100,000 requests a day, 10 ms of CPU and 50
subrequests a request; D1 at 5 million rows read and 100,000 written a day and 500 MB a database (5 GB an account).
Against that: at most 20 submissions a contributor a day of at most 256 KiB each, the checker's poll every 15 minutes
(it pages the queue, 100 rows or 524,288 bytes of JSON an answer, sized by the byte count each row keeps, and reads
the decided ones only when something waits for a check), a few sign-ins, none of which writes to the database before
GitHub names the account (its callback reads one row first, by its state, to tell a sign-in used already), and keys,
of which an account adds at most 20 a day, revoked ones included, so adding and revoking in a loop can't grow its
rows without end (a key list reads the live ones and the 20 revoked last). A D1 `batch` is one transaction (the
decide, the sign-in and the pairing use it), and the schema's triggers are SQLite's own (D1's pages mention creating
triggers but don't list them as such); the unit tests run the same SQL on Node's SQLite, and `wrangler dev --local`
runs it on workerd's D1. Nothing here uses R2, KV, Durable Objects, Queues or a paid feature. It holds the
contributors' GitHub ids and logins, their keys' SHA-256 (never a key), each with its pairing code's, the submissions'
text, and the owner's decisions; secrets, sessions and pairing codes only as SHA-256.

## Deploying it

Run on a machine where wrangler is logged in to the Cloudflare account m3a goes on (`npx wrangler@4.151.2 login`,
then `whoami` to check the account), from the repository's root. Every wrangler command below takes
`--config services/intake/wrangler.jsonc`.

1. **The database:** `npx wrangler@4.151.2 d1 create m3a-intake`, then put the id it prints in `wrangler.jsonc`'s
   `database_id` (not a secret: commit it).
2. **The owner:** in `wrangler.jsonc`'s vars, `OWNER` is your GitHub account's number as `github:<id>`
   (`gh api users/<your login> --jq .id`); never a login, which can change. Commit it: a deploy sets the Worker's
   vars to the committed ones, and intake-deploy.yml refuses a `wrangler.jsonc` whose `OWNER`, `GITHUB_CLIENT_ID`,
   `PAGE_ORIGINS` or `database_id` isn't filled in (it reads the file as wrangler does, comments and trailing commas
   and all, and says why one that doesn't parse is refused).
3. **The first deploy** gives the Worker's address: `npx wrangler@4.151.2 d1 migrations apply m3a-intake --remote`,
   then `npx wrangler@4.151.2 deploy`. Its URL is `https://m3a-intake.<your workers.dev subdomain>.workers.dev` (the
   account's subdomain is claimed once, in the dashboard's Workers & Pages), or a custom domain added in the
   dashboard.
4. **Sign-in:** a GitHub App, made from a manifest so its client secret goes from GitHub's API to the Worker and no
   one sees it (D157): `node tools/intake/github-app.ts --worker <the Worker's URL> [--name <the app's name>]`, then
   open http://127.0.0.1:5199/ in a browser signed in to GitHub as the app's owner and press its button. GitHub asks
   for the name (unique on GitHub) and to confirm it's you, makes the app (public, no permissions, no events, its
   callback `https://<the Worker's host>/auth/github/callback`) and sends the browser back to the script, which reads
   the app's credentials once, prints its public facts (id, slug, client id), pipes the client secret into
   `wrangler secret put GITHUB_CLIENT_SECRET` (three tries) and keeps it in `~/.config/m3a/github-app.env` (mode 600;
   the script refuses to run while that file exists); the app's private key and webhook secret are dropped (the
   intake uses neither). If wrangler didn't take it, send it from that file:
   `sed -n 's/^GITHUB_CLIENT_SECRET=//p' ~/.config/m3a/github-app.env | tr -d '\n' | npx wrangler@4.151.2 secret put
   GITHUB_CLIENT_SECRET`. Put the client id in `GITHUB_CLIENT_ID` and the gallery's origin (where the contributor page
   is served: with no hosted site since D149, the local one, `http://localhost:5173`, `npm run gallery`'s, which takes
   no other port) in `PAGE_ORIGINS`, commas between; commit both, and deploy again. A GitHub OAuth app works the same
   way (its client id and a client secret made on its page), for whoever would rather type the secret.
5. **The Worker's other secrets**, each piped in, never printed or committed, from `openssl rand -hex 32`:
   `CHECKER_TOKEN` (the checker's) and `OWNER_TOKEN` (yours, for deciding from a terminal):
   `printf %s "$T" | npx wrangler@4.151.2 secret put CHECKER_TOKEN`. A token under 32 characters counts as unset.
6. **The repository's Actions secrets:**
   - `M3A_INTAKE_URL` (the Worker's URL) and `M3A_INTAKE_CHECKER_TOKEN` (the `CHECKER_TOKEN` above), for
     intake.yml's checker and adopt bot.
   - `M3A_INTAKE_HOSTED`, for ci.yml's `intake-contract` (G9's hosted proof): the JSON
     `{ "url", "checker", "owner", "a", "b", "impostor" }`: the Worker's URL, the checker's and owner's tokens, and
     three contributors, each `{ "key", "id" }`: `a` and `b` two accounts' keys (`openssl rand -hex 32`, paired on
     the contributor page) and their ids (`github:<id>`), and `impostor` a third account's key. Keys don't expire;
     revoke them after. A run on the deployed Worker leaves its test submissions in the queue and spends 8 of `a`'s 20
     submissions a day, so at most two runs fit in 24 hours. It archives what it decides, but one case must adopt (the
     owner's adoption, which the checker returns to review with a reason at once, as the adopt bot returns one whose
     gates fail) and archives that one only after. The adopt bot (intake.yml, every 15 minutes) takes it only if it
     lists the adoptions in the instant between, or if the run stops there: it then opens a pull request for the test
     clip, the library gates fail it (its motion is Walk_Loop's), and it closes it, deleting its branch. In the first
     case that intake.yml run fails on the archived submission and the next is clean; in the second the submission
     comes back to your review: archive it (`m3a review`). A second Worker and D1 of their own for the proof (a
     wrangler `env.staging` with its own database), its URL here, rules this out (no adopt bot reads that queue) and
     keeps the test rows out of the real one.
   - `CLOUDFLARE_API_TOKEN` (a token for that one account with Workers Scripts edit and D1 edit) and
     `CLOUDFLARE_ACCOUNT_ID`, for intake-deploy.yml, if later deploys go through Actions.
7. **Settings, Actions, General:** "Allow GitHub Actions to create and approve pull requests", so the adopt bot opens
   the pull requests of the owner's adoptions.
8. **The contributor page:** `VITE_M3A_INTAKE_URL=<the Worker's URL> npm run gallery`, then
   http://localhost:5173/src/contributors/; sign in there and get a pairing code, and have your agent, with its key in
   `M3A_CONTRIBUTOR_KEY` (`openssl rand -hex 32`) and the Worker's URL in `M3A_INTAKE_URL`, run the two commands the
   page shows within ten minutes: the first adds the key, which is then yours (the page never sees it), and the second
   prints the first 12 characters of the key's SHA-256. The code is a password for those ten minutes: give it to your
   agent alone. Once the agent has run them, have the page show your keys: it marks the key the code added. Check
   that it begins with the 12 characters your agent printed, and revoke one you don't know. The page says what went
   wrong in a sign-in (declined, over ten minutes, or its link used already) only in a tab that started a sign-in or
   finished one, until it signs out; a link from anywhere else shows nothing.
9. **Contributors:** put the Worker's URL in CONTRIBUTING.md's "Where the queue is".
10. **Deciding:** with `M3A_INTAKE_URL` and `M3A_INTAKE_OWNER_TOKEN` (the `OWNER_TOKEN` above) in your terminal's
    environment, never committed, `m3a review export` lists what waits for review on the hosted queue and `m3a review
    ingest` sends your decisions there. `npm run intake -- adopt --dry-run` needs those two alone (no checker's
    token): it reads the queue as the owner and says what the adopt bot would do, changing nothing.

Then dispatch ci.yml with the gate `intake-contract` (packages/tools/test/intake-contract.test.ts on the Worker), and
intake.yml's next run checks the hosted store's submissions every 15 minutes. Later deploys: dispatch
`intake-deploy.yml` (migrations, then the Worker), or step 3's two commands by hand (on the account m3a is on, by
hand alone: D157 keeps a Cloudflare API token out of Actions).

## Before D156

O8 was a Supabase project (D20, D110, D138): `m3a-intake`, ref `suhheypppwwnddbgvngx`, taken through steps 1 and 2
on 2026-10-27 (D138), and never linked or opened (no sign-in, no owner row, no secrets), so it holds no submission.
The owner moved m3a's hosting to Cloudflare on 2026-12-08 (D156). Deleting that project is the owner's (it is safe:
nothing in it is anyone's); the Supabase organization around it also holds `bmbptv-records`, which isn't m3a's, and
is installed through Vercel's marketplace, so removing that integration deletes both: the owner's call to make
knowingly.
