# Handoff: every phase built; the follow-ups after G10 built (F.1 to F.32); O8 deployed (D157); a tester's report fixed

Phase 7 merged before its gate (michaelcrosato/my-3danimations#13, D103); G7 passed on run 2 on
michaelcrosato/my-3danimations#14 (D107); Phase 8 merged on michaelcrosato/my-3danimations#15 (G8's commands, D111);
Phase 9 on michaelcrosato/my-3danimations#16 (G9's commands passed on run 2, D115); Phase 10 on
michaelcrosato/my-3danimations#17 (G10's commands passed on run 1, D117). After it, an audit (D118, D119) on
michaelcrosato/my-3danimations#18, then the five follow-ups that need nothing from the owner, WP-F.1 to F.5 (PLAN.md §10
"After G10", D121 to D125), on michaelcrosato/my-3danimations#20, three more, WP-F.6 to F.8 (D126 to D128), on
michaelcrosato/my-3danimations#21, and WP-F.9 (D129) on michaelcrosato/my-3danimations#22. Then D131 and the records
(michaelcrosato/my-3danimations#23, #24), WP-F.11 (D132, #25), G8's pass (D133, #26), and the owner's asks after it:
WP-F.12 (D134, #27), F.13 (D135, #28) and F.14 (D136, michaelcrosato/my-3danimations#29, merged as b66f248), then the
records after it (#30, 8c88b42, main's head). On 2026-10-24 a session checked the environment (everything the work needs
is here, and the Supabase connector is now connected), corrected the records and wrote the next goal below (D137),
merged as michaelcrosato/my-3danimations#31 (801f067). On 2026-10-27 the owner started it: items 1 and 2 (D138) and
WP-F.15 to F.18 (D139 to D142) on michaelcrosato/my-3danimations#32, then F.19 to F.21 (D143 to D146) on #33 and the
records (#34, #35). The same day a session on the owner's own box (not a cloud container, D147) checked it and wrote the
goal below; the owner started it: WP-F.22 (npm 12's pack) on michaelcrosato/my-3danimations#36 and F.15's third round
(CI's T1 as two jobs, D148) on michaelcrosato/my-3danimations#37. On 2026-12-08 a cloud session readied it for testers
(WP-F.23 to F.27, D150 to D155, 0.65.0), merged as michaelcrosato/my-3danimations#39, and then, at the owner's word that
everything is on Cloudflare now, moved the hosted intake from Supabase to a Cloudflare Worker and D1 (WP-F.28, D156,
0.66.0) on the branch `claude/wonderful-sagan-zsfxgc`, and fixed the 21 findings an adversarial review of it confirmed
(pairing codes, a stateless sign-in start, paging, deciding from a terminal), then the 60 that four rounds re-running
each fix found (keys' shape, checking which key a code added, pages sized in bytes on named indexes, the checker's races
and refusals, the hosted client's answers, the deploy guard's JSONC), merged as michaelcrosato/my-3danimations#40; on
2026-12-09 a session on the owner's box deployed O8 on 52in1's Cloudflare account (D157, 0.66.1,
michaelcrosato/my-3danimations#41), moved the development tooling to its patched versions (D158, 0.66.2, #42) and fixed
the tester's report (WP-F.29 to F.32, D159 to D170, 0.66.3, #43). This file is what the next session needs; the section
just below is where it starts.

## The next session (after 2026-12-09): a second tester round, the run loops, and the owner's asks

The owner's goal of 2026-12-09 is done: O8 deployed (D157, 0.66.1, #41), the development tooling's Dependabot alerts
closed (D158, 0.66.2, #42), each defect of the tester's report in the tools, the MCP replies and m3a.js fixed with a
test (WP-F.29 to F.32, D159 to D170, 0.66.3, #43), and these records rewritten. The owner delegated the technical calls
to the session ("going forward, you need to make the decisions") and handles no secret: a session may, kept out of
chat and out of every file but the owner's `~/.config/m3a/`.

- **O8, deployed** (D157, from `claude/o8-intake-on-cloudflare`): the Worker `m3a-intake` at
  https://m3a-intake.michael-crosato.workers.dev on 52in1's Cloudflare account, D1 `m3a-intake` with migration 0001,
  its three secrets; the Actions secrets `M3A_INTAKE_URL` and `M3A_INTAKE_CHECKER_TOKEN`; sign-in through the GitHub
  App `m3a-intake`, made by `tools/intake/github-app.ts` (its client secret piped from GitHub's API into wrangler); the
  check that leaves no rows passed; the owner signed in on the contributor page and paired a key.
- **On the owner's box** (`~/.config/m3a/`, mode 600, never printed): `intake.env` holds `M3A_INTAKE_URL`,
  `M3A_INTAKE_CHECKER_TOKEN`, `M3A_INTAKE_OWNER_TOKEN` and the owner's agent's `M3A_CONTRIBUTOR_KEY` (load it with
  `set -a; . ~/.config/m3a/intake.env; set +a`); `github-app.env` holds the app's client secret.
- **Deploys** stay by hand from the owner's box (`npx --yes wrangler@4.151.2 deploy --config
  services/intake/wrangler.jsonc`, with `npm_config_ignore_scripts=true WRANGLER_SEND_METRICS=false`): no Cloudflare
  API token in Actions, since the account also holds 52in1's production (D157).
- **Next, in order:**
  1. A second tester round on 0.66.3 (`docs/TESTING.md`): the first round's report is fixed (F.29 to F.32); what a
     tester finds next comes back as issues.
  2. The CC0 travelling run loops ("Follow-ups recorded" below): a WP for `tools/import/import.ts` to start such a loop
     at its quietest in-flight frame, regenerating MESH2MOTION's loops and their records; the two `core` Quaternius
     clips wait for D63's re-import, and a foot's heading pointing straight down is a format change, a decision first.
  3. What F.30 and F.31 left (the same list): refusals that name a CLI flag in prose, and the lock's note.
- **The owner's, as asks** (none is a session's work): D129's three calls; D122's contacts; D67's census; K5 and key
  fit; the review batch (D146); npm and the release (O2); the Supabase project `m3a-intake` (delete that project alone,
  never the integration, which also holds `bmbptv-records`); the repository's homepage (the dead Vercel site),
  description and topics; G9's contract run (a staging Worker and three accounts' keys); the GitHub OAuth app made
  first for the intake, unused since the GitHub App (delete it or keep it); linking the intake to 52in1's accounts,
  which the owner put off until m3a is tested ("lets keep it separate ... for now").
- **Done outside the repository (2026-12-09):** the repository's 239 Vercel deployment records (vercel[bot]'s) and its
  `Preview` and `Production` environments (no secrets, no variables) deleted, at the owner's word.
- **Learned here:** on the owner's box T2 runs with
  `CHROMIUM_PATH=$HOME/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome` (build 1194 isn't there).
  Its SwiftShader is flaky, more so after a restart ("Follow-ups recorded" says how): `three.e2e.ts:169` failed
  there and then passed, and `capture.e2e.ts` fails, in the whole run or alone. CI's T2 passes both and decides; T2's
  steps after Playwright run there by hand, as `tools/run/e2e.ts` lists them. Git has no identity
  there: commit as `Claude <noreply@anthropic.com>`, per commit. workerd outlives `npx`'s kill and keeps answering on
  port 8787 over a deleted database (`E_STORE` on every route): stop it (`pkill -f workerd`) before the next run. The
  pinned wrangler and the compatibility date move together (a test holds both). Never run Playwright against
  52in1.com; leave no branch, stash or pull request in 52in1's repository. Cloudflare's API can answer a secret's PUT
  with a 500 (code 10013): it took it 20 s later. Making a GitHub App asks for GitHub's sudo mode (the owner's GitHub
  Mobile or passkey): the one step of it a session can't do. A power-down empties the session's scratchpad under
  `/tmp`: keep drafts under `.cache/` (ignored by git). Lanes in worktrees cut from main and picked onto one branch
  meet in each other's pinned texts (F.31's test pinned a `next` that F.30 rewrote in the API's form): run T1 after
  the last pick, not only in each lane.

## The standing goal (the owner's)

Finish my-3danimations: every ledger row (PLAN.md §14) through G10 done, deferred with its reason, or blocked-owner
with its ask on the PR; CI green on the final head. That holds: what is left is the owner's, or new work the owner
picks from the follow-ups below. Ultracode mode (PLAN.md §11, D83): implementers in lanes, the main
session integrates shared files, DECISIONS and merges, and runs every gate in the main checkout; at most 3 lanes,
none during trial batches.

## The ask of 2026-12-08 (D150 to D154)

The owner's, in a cloud session: a page for people to list m3a as a tool on 52in1.com (what it is, how it works, a few
of the best clips, things to try, the feedback loop); how to hand the repository to testers; problems fixed before
testing starts.

1. **The page (F.24, D151):** `apps/showcase` (`npm run showcase`); `npm run showcase -- package --checker
   <52in1>/lib/hub/catalogue-check.mjs` writes `dist/showcase-package/` (`games/m3a-v0.65.0/`, `covers/m3a/`) and
   checks it. Listing it is the owner's: 52in1's `pnpm ingest <out>` and a push to its main, which deploys. A
   visitor's verdict comes back as a GitHub issue; `npm run intake -- feedback <issue>` takes its proposals only.
2. **The handoff (F.25, D152):** README's "Use it" and `docs/TESTING.md` (the prompt for a testing agent, its
   `M3A-REPORT.md`, the tester-report issue template). Nothing is on npm: a tester clones and packs. After a release
   (O2) the tarballs and m3a.js can be fetched by URL; after npm, `npm install @m3a/tools @m3a/three three@0.182.0`.
3. **Fixes (F.23, F.25, F.26, D150, D152, D153):** the MCP server waits for a fresh container's install; m3a.js runs
   its tools on its own host; the manual's example needs no character.glb; pack ends with the install line;
   thresholds in the value's unit; a local library submission says it stays local. Then an adversarial review of all
   of it (F.27, D154): 23 findings confirmed and fixed, among them `--out` wiping a hub's games, the CC BY credit's
   missing source, license and change note, a visitor's issue able to forge the owner's proposals, and 8 tools' help
   examples that failed outside this repository.
4. **The owner's, outside the repository:** the repository's homepage (it points at the dropped Vercel site, D149;
   the showcase is at https://52in1.com/lab/#/g/m3a), its description and topics; the npm name `m3a`; the tag and the
   release (O2). Since D156: which Cloudflare account the intake goes on and its deploy (`services/intake/README.md`:
   the D1 database, the GitHub OAuth app, the secrets); deleting the Supabase project `m3a-intake`, which held no
   submissions (only it: `bmbptv-records` in the same organization isn't m3a's), and the repository's stale Vercel
   deployment records and environments, if the owner wants them gone.

## The goal of 2026-10-27 (D147)

The owner's, started 2026-10-27 on their own box (`/goal`, this text, abridged):

```
Finish my-3danimations per AGENTS.md's rules, through draft PRs each merged green on main: (1) WP-F.22, npm 12's pack;
(2) WP-F.15, T1's headroom, a third way D144 didn't weigh: CI's T1 as two parallel jobs (`npm test -- --shard k/2`),
the session's call under D131; (3) the records for this local WSL box (D147); (4) the owner's asks re-posted once, on
the last PR, with the newest release tag and two dates. Done when (1) to (3) are done, (4) is posted, F.15 is done or
stays blocked-owner with its numbers, the ledger, PROGRESS, HANDOFF and DECISIONS agree, and CI is green on main.
```

1. **Done (F.22, #36, D147).** `packReport` reads `npm pack --json` as npm 11 and npm 12 write it; `pack --check` and
   T2 pass on npm 12.1.0 here.
2. **Done (F.15's third round, D148, #37):** `--shard k/n` on `npm test`, ci.yml's T1 as two jobs side by side (T0 in
   the first) on this public repository's free runners, nothing moved out of T1 (D144 weighed a larger runner and a
   quarter of T1 moved to T2). Here on four cores T1 34.5 s whole, its halves 18.3 s and 20.5 s; in CI the halves
   51.3 s and 45.2 s on 9419192, 37.8 s and 60.0 s on a8699ba (98.4 s and 102.2 s as one job on #36 and main).
3. **Done (D147, #36):** AGENTS.md's line, the rules learned and Last measured below.
4. **Posted on #37** (the last PR): the owner's asks once, with the tag (`v0.64.1` on main, no version after it
   planned) and two dates: `m3a-intake` may pause after a week idle (about 2026-11-03) until O8's step 5 secrets exist
   (restorable), and npm stops taking `npm publish` with a granular token in January 2027.

## The goal before it (2026-10-24, D137): done (F.15 in the one above)

Everything the session can still do, as one goal for the owner to start (`/goal`, then this text):

```
Finish my-3danimations per docs/HANDOFF.md "The next goal", by AGENTS.md's rules, through draft PRs each merged
green: (1) the dev dependencies' npm audit advisories, in their own commit; (2) O8's steps 1-2 through the Supabase
connector (D137); (3) one WP each for Swim_Idle_Loop under its floor, `describe` naming turns and bends, the engine
sheet, the encoder's steady rounding (D135) and T1's headroom; (4) B1's floor with G7's B1 evidence re-run (~$12);
(5) the owner's next review batch on the site. Done when each is done or blocked-owner with its exact ask posted,
the ledger, PROGRESS, HANDOFF and DECISIONS agree, and CI is green on main.
```

What each item means and when it is done:

1. **Done (52c789b, D138).** **The dev dependencies' advisories** (D137): `npm audit` reports 6 (2 high, 4
   moderate), all in the root's dev tooling and none in a shipped `@m3a` package: `@modelcontextprotocol/inspector` 2.9.0 (its MCP client and server;
   fixed in 2.12.0; `mcp-smoke` drives it), `vitest` 4.1.11 (its mocker; fixed in 4.1.12) and `fast-uri` 3.1.8 (under
   `ajv`; `npm audit fix` moves it in the lockfile). Done when the pins move exactly, in a commit of their own first
   (AGENTS.md), `npm audit` reports none, and T0, T1 and T2 pass (`mcp-smoke` on the new Inspector).
2. **Done (D138): the project `m3a-intake` (`suhheypppwwnddbgvngx`), checked live; steps 3 to 6 asked.** **O8's
   steps 1 and 2** (`services/intake/README.md`, D130, D137): `create_project` on the free plan in the one
   organization D137 names (a nonzero quote waits for the owner), `apply_migration` with `migrations/`,
   `deploy_edge_function` `submit` with `verify_jwt` off. Done when the tables and their row-level security are there
   (`list_tables`, `get_advisors` answered), the function refuses a submission without a key, the README records the
   project's ref and URL, and the PR asks the owner for steps 3 to 6 with the project's own values filled in (the
   OAuth callback, the contributor page's redirect URL, the secrets' names). G9 stays blocked-owner on those, the
   contract run, an adoption by a merged PR and the 70% approval.
3. **The five follow-ups no decision deferred** (below), each a WP of its own in PLAN.md §10 "After G10" (the template,
   Verify, a ledger row, a version and changelog lines):
   - **Done (F.17, D141): its legs within 1° of its data.** Swim_Idle_Loop's body under its floor (D136): done when
     `apps/gallery/src/playback.test.ts` no longer names it (it agrees with its data on every test character), or a
     decision answers it with numbers.
   - **Done (F.16, D140).** `describe` names a turn and a bend (Pick_Up_Basket reads "walks; stands"): done when the
     turn's side and size and the bend are in its text within its token bound, its truth clips still read right.
   - **Done (F.18, D142): `npx m3a sheet <clip> --character gen-1`.** The engine sheet (D136, the owner's idea): the
     gallery's character drawn at the sheet's moments beside the sheet, the data comparison's numbers under each frame,
     from a tool (principle 2), images to `check-output/`.
   - **Done (F.19, D143): the four idles' pelvis under its capture's, 13 → 3 past 1.5 times.** The encoder's steady
     rounding of the hips, chest and head (D135's follow-up): done when the idles it names move no further than their
     capture, measured as D135 measured them, the sets re-imported byte for byte, the frozen spec untouched.
   - **Done (F.15, D139, D144, D148): two rounds, T1 here 104 → 98 s; the third, CI's T1 as two jobs (#37).**
     T1's headroom (Last measured): the slowest files made faster, never the budget raised, until T1 sits well under 90
     s here and in CI.
4. **Done (F.20, D145): B1 5/5, discovery 2/2, its G7 variant 5/5, $3.02.** **B1's floor** (D123, D131): B1's grader
   reads heights from the body's measured floor, then G7's B1 known-goods and variants run again with real agents (about
   $12, 1.5 hours), the result logged. The owner's last goal kept it deferred until their go (#24): this goal, started
   as written, is that go; without item 4 it stays deferred.
5. **Done (F.21, D146): `bench/results/gates/reviews/queue-0.64.0.json`, the site's newest; the review asked.** **The
   owner's next review batch:** `npx m3a review export` (the unreviewed and stale clips: Jump_Twist cut again, the idles
   whose reviews were dropped, and Pick_Up_Basket and Wrench_Bolt to look at again), committed as a batch the site
   carries (D132), its link posted for the owner.
6. **The owner's, asked once each with exactly what is needed, never done for them:** the verdict on Pick_Up_Basket
   in their words; the batch's review; O8's steps 3 to 6; G9's approval and adoption; G10's confirmation (O9, "wait");
   O2's publish steps on the latest tag (below).

Left as they are, each with its reason: the follow-ups D131 deferred or kept (the five contact-less loops, a linear
planter and key fit, the adopt bot's monopoly, a gate over the whole rate sweep, the mirror census, D129's calls),
MIGRATING's gaps (with G10, O9), an AI visual pre-screen (the owner's call, D136), and the on-demand WPs (PLAN.md §10:
none of their triggers has fired). Add `ultracode` to the goal to run its WPs in lanes (D83).

## Where things stand

- **Version 0.66.3 on main.** Every WP through 10.2, F.1 to F.32 is done; G0-G8 passed; G9 and G10's command sets
  passed and each waits on the owner (blocked-owner, its ask on its PR):
  - **G8** (#15): **passed** on 2026-10-22 (D133): the owner's review of G8-run-1's `queue-0.56.0.json` on the
    site's review page, applied with `npx m3a review ingest` (20 decisions, 18 approved, 2 flagged); its notes are
    FEEDBACK-LOG F7, its two task proposals REVIEW-PROPOSALS. It found 74 of 98 STYLE100 idles frozen, Jump_Twist cut
    before its jump and names that mislead an agent: WP-F.12 (D134, the page's guide and each card's "What it should
    show") and WP-F.13 (D135: frozen clips 102 → 17, each fit bounded by the clip's own motion, steady knees, recipes
    keeping the sway, a still check in QA and the intake, Jump_Twist cut again) are done.
  - **G9** (#16): the contract suite against a staging Worker with three accounts' keys; an adoption through a merged
    PR; the owner's approval of 70% of `bench/results/gates/G9-run-2/queue.json`. O8 is deployed (D157): the Worker,
    its D1 database and its secrets on 52in1's Cloudflare account, sign-in through a GitHub App, the Actions secrets
    `M3A_INTAKE_URL` and `M3A_INTAKE_CHECKER_TOKEN` (intake.yml), and "Allow GitHub Actions to create and approve
    pull requests" on. Still the owner's for that gate: the staging Worker and the secret `M3A_INTAKE_HOSTED` (ci.yml's
    `intake-contract`); deploys stay by hand, so `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`
    (intake-deploy.yml) stay unset. The Supabase project of D138 is superseded and was never linked.
  - **G10** (#17): another repository consumes the package or certifies against the vectors, and the owner confirms
    it (O9: proposed in docs/MIGRATING.md and spec/conformance/CERTIFYING.md, never acted on there).
  - **O2 answered (D130): publish now under `@m3a/*`.** The session built `publish.yml` (WP-F.10) and never publishes;
    the owner's steps, each as `michaelcrosato` (`tools/bundle/README.md`, "Publishing"): the npm organization `m3a`;
    a granular token ("Read and write (publish and stage)" on `@m3a` alone, Bypass 2FA, 90 days at most); the
    environment `npm` (the owner its required reviewer, Prevent self-review off, administrators' bypass off,
    deployment from `v*` tags alone, the token as its secret `NPM_TOKEN`, never a repository secret); the variable
    `M3A_O2_PUBLISH=yes`; a tag ruleset `release tags` on `v*` (restrict creations, updates and deletions; only the
    repository admin bypasses); the latest release's tag, `v0.64.1` on main's head (its packages at 0.64.1 since
    #36's merge d4d7ba3; no release tag exists yet; any `vX.Y.Z` on main whose packages are at X.Y.Z publishes),
    made by the owner (the session's git connection refuses tag pushes, D131); Actions, publish, Run workflow with
    "Use workflow from: Tags → v0.64.1" and `v0.64.1` as the tag; the publish job approved (Review deployments → npm).
    Before January 2027 (npm stops taking `npm publish` with a granular token): each package's trusted publisher, `npm
    publish` ticked under Allowed actions. For the sets as release assets: the variable `M3A_O2_RELEASE_ASSETS=yes`,
    release.yml run on the same tag, the draft release published. **O3 dropped** by the owner (2026-11-02, D149): no
    deployment to Vercel, its project gone, `vercel.json` deleted; the site is hosted nowhere. The review page opens at
    `npm run gallery`'s `/src/review/`; the whole site builds with `npm run site` into `dist/site/`, checked by T2's
    previews e2e. Another host is the owner's to ask for.
- **The owner's asks after G8, each a WP of its own:** F.11 (#25, D132): each review card plays its clip in place,
  links it in the gallery, and the page opens G8's batch at load. F.12 and F.13 above. F.14 (#29, D136): reviewing
  CMU_CURATED/Pick_Up_Basket in chat, the owner saw it "do a 360 and then walk backwards"; their experiment (gen-1
  painted as the sheets' mannequin, captured at the sheet's 12 moments from its view) showed the gallery turning the
  character by the root's heading on top of the turn its pose already carries. One rule now: a pose carries its clips'
  turn, a root places it, and core's `AnimatorPose.turn` is what the root has turned beyond it (attach writes it;
  `Animator.place` is new); the raster and `graph.sim` follow it. `apps/gallery/src/playback.test.ts` compares what
  the gallery plays with each clip's data (facing, travel's direction, limbs): 55 clips off by up to 179° on gen-1
  before, 0 of 1,398 after. The test characters are painted (left side blue, the back darker, a red nose; a legend
  beside the gallery's stage). After the merge, the live gallery captured at the sheet's moments matched the sheet in
  both views (three-quarter, top).
- **The in-chat review, open:** CMU_CURATED/Pick_Up_Basket@04c9a32eadf4 on the fixed gallery: it walks forward about
  2.5 m, bends to the basket, turns about 190° to its right, walks forward back toward its start and bends again; its
  description is "Walks up to a laundry basket and picks it up" (no turn, no walk back). The owner's verdict is
  pending: record it in their words alone (`npx m3a review approve|flag CMU_CURATED/Pick_Up_Basket@04c9a32eadf4
  --note "<their words>"`). Their G8 review of it (approved, FEEDBACK-LOG F7.9) stands until they remake it.
- **The follow-ups built (#20, 2026-10-21, the owner's pick):** the m3a bin refuses a Node without `import.meta.main`
  and the hook no longer deletes node_modules under the MCP server (F.1, D121); `STYLE100_RUN/OnHeels_Run` planted by
  its whole sole, the other five `unplanted` loops answered with numbers (F.2, D122); the root-motion rate sweep,
  479 of 24,330 rows baselined (F.3, D123); the manual teaches `LibraryError` and gap 10's six names, 7,998 of 8,000
  (F.4, D124); T1's files share their worker's modules, CI's T1 79.1 s from 126.1 (F.5, D125). The briefs re-run with
  real agents after F.2 and F.4 (`bench/results/2026-10-21-*`): B1 5/5 (discovery 2/2), B2 to B7 5/5 each,
  every G7 held-out variant 5/5, B8 5/5, its G9 variant 5/5, B8-ten 1/1: 83 of 83 trials, $13.36.
- **The next three (#21, 2026-10-22, the owner's pick, built by a workflow: two lanes, each WP reviewed by two
  adversarial reviewers and fixed):** T2 under its budget: Playwright on four workers, T2 sweeping two of the rate
  sweep's bodies and ci.yml's `rates` job all six on every pull request (F.6, D126); the rate rows triaged, two loops
  read again in core (held within 10% of H0, retimed too), 473 rows on 126 loops, each loop answered with one of 7
  causes (F.7, D127); the manual teaches the test characters, `loadGlb` in a page and the attached player's `apply()`,
  7,999 of 8,000 (F.8, D128). The briefs re-run with real agents after F.7 and F.8
  (`bench/results/2026-10-22-*`): B1 4/5 (discovery 2/2), B2 to B6 5/5, B7 4/5; G7's variants B1 4/5, B6 4/5, the rest 5/5; B8 5/5, its G9 variant 5/5, B8-ten 1/1: 79 of 83 trials, $13.82; two of the four misses are B1's floor.
- **F.9 (#22, 2026-10-22, the goal's "fix through the writer what the contacts can fix"):** the 126 failing loops read
  by a rule written before the sweep was read (`tools/facts/readings.ts`: core's twelve named readings held to D108's
  bar at five speeds, the one nearest the captured speed), 57 another reading, then vetoed by the sweep, the judge and
  QA: 45 adopted, written by the importer `labelled` and named in `facts.reading`; spec §7.1 and §7.3 amended
  compatibly and refrozen (D129, made without the owner's answer: reversible by reverting its commit; dropping the names
  in `tools/import/sets.ts` and re-importing the 7 sets reverts only the clips, and `rates.json`'s answers come back
  from 0.55.3). 473 → 428 failing rows (0 added), 108 loops answered; the judge
  one fail gone, none added; QA 1,015 / 229 / 154. No clip a brief's agent picks moved, so no brief re-ran.
- **Review bots:** every finding on #14 to #18 is fixed or answered on its thread (D115, D117, D120); on #20 Codex didn't review:
  its connector answers the PR's account (michaelcrosatoDM) with "create a Codex account", so only the owner's
  `@codex review` runs it; an independent reviewer's four findings were fixed in 5c348a8 (D121, D123). On #21 each
  WP's two reviewers' findings were fixed before the PR (D126 to D128); Codex again doesn't serve its account.
- **Last measured on the owner's own box** (D147: Ubuntu 26.04 on WSL2, 20 cores, npm 12.1.0), 2026-10-27: T0 8.7 s;
  T1 21.1 s (1,344 passed), 37.8 s on four of the cores, its halves 18.6 s and 20.2 s; on F.22's tree T2 146.7 s
  (Playwright 39 passed in 57.5 s, QA 4.9 s, the sweeps' 275 tests 73.6 s, the rate sample's 8,110 rows 10.6 s) and
  `pack --check` 12.1 s.
- **CI after F.15's third round** (D148, GitHub's runners): #37's 9419192, T0 14.4 s, T1's halves 51.3 s and 45.2 s;
  a8699ba, T0 10.8 s, 37.8 s and 60.0 s. As one job, T1 98.4 s on #36's e3cb3d4 (T2 558.2 s there, a slow runner)
  and 102.2 s on main at d4d7ba3.
- **Last measured (4 CPUs in a cloud container; GitHub's runners):** on main's a5b086f (#33's merge, 2026-10-27): CI
  green, T0 13.4 s, T1 92.2 s (1,351 passed, after F.15's second round); #33's last head 7643190: T2 592 s on a slow
  runner (over its 480 s, under the 720 s at which it fails; 448 s on 61e475f). On #32's 435fff0 (F.18): CI all
  green, T1 99.4 s (1,349 passed), T2 307 s; on 2104ac7 T1 105.8 s, T2 398 s. Here (a container about 1.6 times
  slower than D137's): T1 112.9 s, burning 411 s of CPU on its 4 cores, T2 651 s (Playwright 368.5, the sweeps 227.1).
  Before, on main's head 8c88b42 in a fresh container (2026-10-24, D137):
  T0 19.5 s cold (over 15 s on cold caches only), T1 88.4 s (1,343 passed, budget 90: the headroom follow-up), T2
  337.1 s (Playwright 39 passed in 167.0 s, QA 11.1, the sweeps 132.2, the rate sample 26.7, 0 rows unbaselined).
  F.14 on 57b61b9 here: T1 68.7 s (1,344 passed), T2 277.6 s
  (Playwright 39 passed, the sweeps 137 tests); CI on #29's head 47ed20e, all green: T0 7.9 s, T1 108.8 s, T2 289.9 s
  (playwright 148.4, QA 5.8, the sweeps 116.1, the rate sample 19.6), the `rates` job about 2 minutes. CI's T1 swings
  with the runner for the same tests: its step took 58 s on main after #29's merge and 106 s after #28's; over 90 s it
  warns, at 135 s (1.5×) it fails (follow-ups). Before: T2 300.4 s here at e766496 (0.56.0); T0 about 3 s warm;
  `pack --check` about 21 to 33 s.

## Next, in order

0. **First:** the next session's section above (a second tester round, the run loops). The ask of
   2026-12-08 (above, D150 to D154): built; testers' reports come back as issues (`docs/TESTING.md`).
   The goal of 2026-10-27 (D147, D148): done on #36 and #37, the owner's asks posted on #37 once.
1. Whatever the owner sends back: their verdict on Pick_Up_Basket (above), the batch's review file (`npx m3a review
   ingest <file>`, its notes into docs/FEEDBACK-LOG.md and a threshold or task proposal into docs/REVIEW-PROPOSALS.md),
   O8 linked (the contract run, the first adoption by the bot), another repository's use confirmed (G10).
2. The batch (D146): the site opens `reviews/queue-0.64.0` at load; a later `npx m3a review export --on <clips>`
   committed to `bench/results/gates/reviews/` supersedes it. D135 and D143 say what to look at in it (the idles under
   0.8 of their capture's sway, the feet that follow the hips' rounding); Pick_Up_Basket's and Wrench_Bolt's reviews
   stand until the owner remakes them.
3. The other follow-ups below stay as D131 calls them (deferred or kept, each with its reason) until the owner says
   otherwise.

## Follow-ups recorded, owned by no WP yet

- D154's open points: the manual is at 7,997 of 8,000 tokens (D159; a line more needs a cut or a decision); the CC BY
  change note is one constant for every set.
- D154's final check (the tester's report: a three.js knight built from the manual alone): each defect in the tools,
  the MCP replies and m3a.js fixed with a test, WP-F.29 to F.32 (D159 to D170, #43). What it left:
  - **The CC0 travelling run loops fail `metrics`** (MESH2MOTION/Jog, Run_Female, Sprint; both Quaternius sets'
    Jog_Fwd_Loop and Sprint_Loop, two of them `core`): seamVelocity on all seven (toe or knee 3.94 to 7.72 m/s against
    fail levels of 3.69 to 3.86), twistFlip on five (a foot's heading 164 to 174° with the foot straight down: both
    Jog_Fwd_Loops and Run_Female; a straight leg's twist 170 to 177°: both Sprint_Loops), jitter on Run_Female (96 mm,
    fail 87). Not travel against stride (slide 3 to 28 mm, skate 0) nor the import's scale (both rigs, hips 877 and
    917 mm, cover 5.5 m a cycle): 5 to 6 m/s is the source's bounding loop (0.1 s stance, 0.37 s flight, 2.5 to 2.8 m
    steps; M2M's copies 1.25 times longer, 4.7 m/s). Each loop is cut on the left heel strike; restarted mid-flight in
    memory, keys unchanged, seamVelocity drops to 1.25 m/s (M2M Jog, then passing), 2.2 (Q Jog), 3.12 (Run_Female),
    3.28 (M2M Sprint, a warning) and 4.16 (Q Sprint). The fix: `tools/import/import.ts` starts a travelling loop at
    its quietest in-flight frame (every key the source's), regenerating MESH2MOTION's loops and records (a phase shift,
    which a blend by normalized time notices); the two `core` Quaternius clips wait for D63's re-import; a foot's
    heading straight down is a format change (core's encoder), a decision first. retarget.apply now fails them (D170).
  - Some refusals still name a CLI flag in prose (`library submit`'s `--by`, import's "`--license X` contradicts",
    the workshop's `--save_as`), which reads as the CLI's on MCP (D163).
  - The lock's `about` note, which `npm run library -- lock` writes and every pack's lock carries, cites
    `spec/MOTION.md` §9.2 (never a reply; D163's test lists it): it can name the repository's URL at the next lock.
  - A pack made before 0.66.3 has no `elsewhere` in its lock, so its missing sets still read "no set, did you mean"
    (D166); a clip an older `m3a fix` saved keeps core's version in `facts.by`, and submit refuses it, saying to run
    fix again (D167).
- T2 in a cloud container on 2026-12-08 (Chrome for Testing 158.0.8127.88, the pre-installed browser): one test
  fails, `tests/e2e/three.e2e.ts:169` (WebGPURenderer on the WebGPU backend): on SwiftShader's fallback adapter the
  device is destroyed at the first readback ("A valid external Instance reference no longer exists"). It fails the same
  way at main (38c6475) in a worktree, alone and in the whole run; the other 40 pass. CI's own browser is not that one,
  and the test is kept as it is (not skipped): it needs a run on the owner's box or a CI T2 to say whether three or the
  browser moved.
- T2's Playwright on the owner's box (2026-12-09): `capture.e2e.ts` fails there, at main as on a branch: in the morning
  its first rig (gen-0) in the whole run alone, passing alone (9 of 9, D158); after a restart, 1 to 5 of its 9 rigs
  alone too, with one worker as with four, at main's code as on #43's branch. Three's WebGL readback
  (`_clientWaitAsync`) rejects with no reason when SwiftShader's `clientWaitSync` answers `WAIT_FAILED`, so the
  page's catch reads `.message` of `undefined`. `three.e2e.ts:169` (WebGPU) failed there in the morning and passed
  after the restart. CI passes both. If capture should hold there too: it could turn a reasonless rejection into a
  `CaptureError` and read back once more.
- A T2 hang seen once (2026-10-28, #37's 70a2754, a slow runner: Playwright 331 s): `tests/e2e/review.e2e.ts:553`
  ("one card at a time"), at line 410, waited out its 240 s on `__m3a.frame()`, whose readback (three's
  `readRenderTargetPixelsAsync`) never settled after the held clock resumed. The page and the test were unchanged since
  #33; the same test passed on #36's T2 and 7 times here on two cores (once in the whole suite). If it comes back:
  bound the readback with a timeout in the test and read which backend the stage was on.
- An AI visual pre-screen of every clip (D136): considered, not built (the owner's call): only if the data comparison
  misses what a reviewer sees.
- CI's T1 (D148): two jobs side by side, each half of its files (58 to 109 s whole on GitHub's runners before, for the
  same tests). If a half nears 90 s again, a third part (`--shard k/3`, the matrix's shards 1 to 3) costs nothing more
  on this public repository, before anything leaves T1; the slowest files made faster still (PLAN.md §6).

- The rate sweep's 428 failing rows on 108 loops, each loop answered with its cause in `library/baselines/rates.json`
  (D127, D129). D129's three calls are the owner's, each reversible: the spec's amendment (`labelled` covering a named
  reading, `facts.reading`), the six readings new to core (31 of the 45), and the bar ("no failing row added"; "no
  still-failing row reads worse" would adopt 25). The 12 readings the veto turned down are named in D129; 53 of the 84 rows
  the 45 still fail read further past their fail level. A retimed `STYLE100/Rushed_Walk` (×1.5, ×2) reads a contact
  the planter pulls 12.2% of H0 on every reading, answered there.
  The adopt bot doesn't regenerate the baseline: an adopted locomotion loop that fails a row fails the `rates` job
  until baselined or fixed, and must carry an answer.
- Gates and the rate sweep (D126): a gate's T2 step now holds the two-body sample (8,110 of 24,330 rows); every row
  runs in ci.yml's `rates` job on every pull request. A gate whose proof should hold every row adds
  `["the rate sweep in full", "sweep", "--rates", "--check"]` to its set in PLAN.md §9.3: the owner's call.
- The five loops still without contacts (D122): `WideLegs_Walk` (both feet slide outward), `Drunk_RunBack` (its feet
  never leave the floor), `Boxing_Guard_Loop` (skims between stances), `Run_Anime` and `Run_Stealth` (a still root
  under sweeping feet). No reading the planter holds exists; a contact that moves with the foot (a slide the planter
  follows) would be a new kind of contact, the spec's call.
- Manual: gap 1's page loader (`directory`, `defaultSets`, `new Library(source)`) and the types the consumer lab names
  (left to the compiler) are all MIGRATING still lists; the manual is at 7,997 of 8,000 tokens (D159).
- Intake: refusing every clip added outside the adopt bot (§8.4 after G9). D113's call stands until the importers'
  and procedural sets' regenerations go through the bot; then `gatesOf` refuses an added clip without intake
  provenance (a fixture planting a clean clip into an existing set proves it).
- Core: a linear planter (K5) and key fit (D96; the tools bound them). Both change outputs bit for bit, so the frozen
  vectors, the A/B hashes and the cross-engine checks are re-baselined by a decision; other implementations certify
  against those vectors (G10's route), so it waits for one.
- Index: each regeneration before a commit mints a version (D113 accepts it); a namespace's proof vouches by content
  id, not digest, and the owner kept it so (D120).
- Library: the census counts a motion and its mirror apart by design (D67: a game needs each side), while WP-9.3's
  dedup reads Mesh2Motion's `Dodge_left`/`Dodge_right` as one motion mirrored; counting them once reverses D67, the
  owner's call.
- shardfall's tier 1b waits on its glTF reader's Rigify look (CERTIFYING.md, D116; O9: a proposal).

## Rules learned the hard way

- Decision text and review findings go into tracked files at once, never the scratchpad (the first pause lost b0's
  decision and retarget's round-2 findings). On the first usage-limit error: WIP-commit and merge every lane, push,
  update this file, stop.
- GitHub: in a cloud container `gh pr` and GraphQL return 403; use the GitHub MCP tools or `gh api` REST (on the
  owner's own box `gh pr` works, D147). git push works. Squash merges
  only, and the head branch is deleted on merge; `main` is unprotected, so "merge only when green" is ours to keep.
  Writes act as an owner's login (michaelcrosato to #19, michaelcrosatoDM on #20, which Codex's review bot doesn't
  serve): every session comment opens with `<!-- m3a-session -->`, owner evidence (phone notes, approvals, adoptions)
  is never authored by the session, and no review is approved by it.
- No Vercel and no Supabase (D149, D156): the owner moved to Cloudflare. The Vercel project is gone and `vercel.json`
  deleted; the Supabase organization ("michaelcrosato-1122's projects") sits under Vercel's marketplace, so removing
  that integration deletes its resources, `bmbptv-records` included (not m3a's: never touch it). Cloudflare: the
  session's connector reaches an account of its own that holds nothing, not the one 52in1 deploys to; ask the owner
  which account the intake goes on before any write there, and write nothing there unasked (deploying is publishing).
  Wrangler runs pinned through npx (`npx --yes wrangler@4.151.2`, with `npm_config_ignore_scripts=true
  WRANGLER_SEND_METRICS=false CLOUDFLARE_CF_FETCH_ENABLED=false`, so it sends no telemetry and fetches nothing from
  Cloudflare), and `wrangler dev --local` runs the Worker on workerd here with no account (services/intake/README.md,
  "Running it on workerd"). Actions: the GitHub MCP tools read runs, jobs and logs (a job's `logs_url` downloads with
  curl); other Actions calls returned 403 before.
- What the owner sees on a page is evidence (D136): before answering that a clip doesn't do what they saw, put the
  page beside the data. The sheet (`npx m3a sheet`, about 540 tokens a picture at 1000×404) draws the keys alone; the
  painted gen-1 captured at the sheet's moments and view shows what the engine plays, and `npx m3a sheet <clip>
  --character gen-1` draws the engine's pose under the data's with how far they part (D142). The unpainted mannequin read the
  same from the front and the back, and the session wrongly told the owner they saw it wrong; the paint, then
  `apps/gallery/src/playback.test.ts`, settled it.
- Playwright's clock: a hold (`pauseAt`) of a flowing clock can leave the page's next frame due past the clock's now,
  so a `runFor` then runs no frames (#30's T2: the gallery's rate 1 moved 0 s after holding twice). Hold, then
  `runFor(16)` until the page's loop shows a frame, before measuring; the review and gallery e2e both do now.
- Worktrees, where the classifier allows them: link the main checkout's `.cache/src` into the worktree or the library
  sweeps fail.
- `npm run bench` writes into the tracked `bench/results/`: commit gate and Verify records on purpose, move stray
  probes out by name (a glob once moved committed files: restore with `git checkout -- bench/results/`).
- Time T0 and T1 with no lane testing; 4 CPUs make local timings load-sensitive. A fresh container's first
  `npm run check` can fail T0 on time alone (cold type-check and lint caches): run it again before calling it a
  regression.
- Two lanes can meet at a merge (the bin moved to `dist/` in one, the skill calling `npx m3a` in another): run T1 on
  the merged head before pushing.
- In this container the auto-mode classifier may refuse `git worktree add` and deleting local branches: lanes can
  share the main checkout on disjoint files, without committing, the integrator committing after T0 and T1 (D118;
  three lanes so again for F.2 to F.4, each writing its record to an untracked docs/lane-F<n>.md).
- The m3a MCP server's CONNECTION_CLOSED was the hook's `npm ci` deleting node_modules as the server started, not the
  container's Node 22 (D121): the hook now skips a current install; on a fresh container's first start the server may
  still race the install, and `/mcp` reconnects it (2026-10-24 it did race; started by hand after, it served its 22
  tools).
- Generated clips carry the package version (`facts.by`, the producer's), so a version bump changes their bytes and
  every id hashed from them: a test or a reply must never depend on hash order (`library status` did, D125).
- T1 shares modules between files (D125): a test that mocks a module does it with `vi.doMock` inside the test and
  `vi.doUnmock` plus `vi.resetModules` after; a test that sets process state puts it back. Check a change with the
  files shuffled (`npx vitest run --sequence.shuffle.files --sequence.seed=<n>`), not the tests: some files run their
  tests in order on purpose.
- Never push to my-3dge or shardfall (O9); never publish (O2 answered: the owner starts `publish.yml`, D130); Claude
  models only (O10).
- The session's git connection pushes this session's branch alone: a tag push is cut off ("unexpected disconnect").
  Release tags are the owner's to make (and the `v*` ruleset makes them the owner's alone, D130, D131).
- A local checkout (the owner's own box, D147): the session hook exits outside cloud sessions, so run
  `CLAUDE_CODE_REMOTE=true .claude/hooks/session-start.sh` once (npm ci, the rigs, the held-out rigs, the pinned
  sources; the m3a MCP server needs node_modules, then `/mcp`). Playwright 1.56.1 refuses Ubuntu 26.04: Chromium 1194
  comes from `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright install chromium` (its cleanup removes
  other cached Playwright builds). npm there is 12 (CI's is 11; F.22). The intake's tests need no database server
  (D156): Node's own SQLite stands in for D1.
- The owner's standing rule (D131): a minor decision, or one the owner doesn't answer, is the session's, made forward
  by the North Star and logged; the owner's evidence (reviews, approvals, adoptions) and what reaches outside the
  repository stay the owner's.
