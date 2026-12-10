# Testing m3a with outside agents

For the owner and the people who test m3a for the owner: what to hand a testing agent today, the report it writes, how the
report comes back, what the owner does with it, what not to ask of a tester yet, and what changes after a GitHub
release and after npm. Written 2026-12-08, when nothing is on npm yet.

## What to hand a tester

**To test m3a on its own, the repository's URL is enough:** https://github.com/michaelcrosato/my-3danimations. An agent
clones it, runs `npm ci` (about 7 s), then `npx m3a help`, and reads `llms.txt` and `packages/tools/MANUAL.md`. Claude
Code started in the clone offers the MCP server from `.mcp.json` (approve it once); in a cloud session it waits for the
SessionStart hook's install before it starts. Give it a task too, or it tours the tools and learns little.

**To test m3a in the tester's own game**, there is nothing to install by URL yet: the agent clones m3a beside the game,
packs it and installs the tarballs (README.md, "Use it"; about 35 s). The prompt below does it.

Node 24.2 or later either way (Node 22.18 and later work, with a warning on every command).

## The prompt

Copy it whole, put the task in place of `<THE TASK>`, and paste it into the agent's session in the game's directory.
For a test inside the clone, replace the Setup steps with "clone the repository, run `npm ci` in it, and work there".

```text
Try m3a, a humanoid character-animation package built for AI coding agents:
https://github.com/michaelcrosato/my-3danimations (MIT). It is not on npm yet, so install it from a packed clone,
and never run `npx m3a` before step 3: npx would fetch whatever npm holds under the name m3a (nobody's yet).

Setup (Node 24.2 or later: check `node --version`):
1. git clone --depth 1 https://github.com/michaelcrosato/my-3danimations ../m3a
2. (cd ../m3a && npm ci && npm run pack)
3. v=$(node -p 'require("../m3a/package.json").version')
   npm install ../m3a/.cache/pack/m3a-{core,sensors,io,library,three,tools}-$v.tgz three@0.182.0
4. mkdir -p .claude/skills && cp -r node_modules/@m3a/tools/skills/m3a .claude/skills/
   (not Claude Code? read node_modules/@m3a/tools/skills/m3a/SKILL.md)
5. Check: npx m3a version prints "m3a <version>, clip format 2.0".
   For the MCP server: claude mcp add m3a -- npx -c "m3a mcp" (run it here: elsewhere it stops with "m3a: not found")
Read node_modules/@m3a/tools/MANUAL.md before you write code. Then: <THE TASK>.

When you are done, or stuck, write M3A-REPORT.md in this project, with these sections:
- Setup: your model, `node --version`, `npx m3a version`, the OS, and how long the setup took.
- Task: what you built, and whether it works.
- Calls: each m3a command, MCP tool or API function you used, and whether it did what you expected.
- Misleading or missing: what in the manual, a reply or an error sent you the wrong way, or wasn't there.
- Clips: the clips you picked, and whether each one's motion matched its words.
- Changes: what you would change in m3a, most important first.
Don't edit node_modules or ../m3a. Don't send clips with `m3a library submit`: it keeps them on this machine.
```

Good tasks are small and real: "make the knight walk, run and swing a sword in our scene", "pick an idle and a death
for the enemy and wire them to its health", "check our character binds and say what's wrong with its rig". An agent
with no shell has only m3a.js for now (below).

## How a report comes back

- **A GitHub issue** on the repository, from the "Tester report" template
  (https://github.com/michaelcrosato/my-3danimations/issues/new?template=tester-report.md), with M3A-REPORT.md pasted
  in; a GitHub account is needed. The template asks for the same sections.
- **Or the file itself**, sent to the owner however the tester reaches the owner.

Ask testers to keep their game's code and secrets out of it: the report is about m3a, and an issue is public.

## What the owner does with a report

1. Read it, then hand it to a session in this repository: "record this report as a FEEDBACK-LOG source", with the
   file or the issue's number. A cloud session reads an issue over REST, since gh's GraphQL commands are refused there:
   `gh api repos/michaelcrosato/my-3danimations/issues/<N> --jq .body`.
2. The session writes it as the next source in `docs/FEEDBACK-LOG.md`, F8 onward, as F1 to F7 were: who, when and
   which model family; one line per point not acted on, with its theme and status; a theme counts its sources, and
   at three sources (or two from different model families) the next WP that touches it takes it up. A point acted on
   becomes a WP or a decision, then a changelog line.
3. The showcase's feedback issues ("Looks right" / "Looks off" on its clips) go through
   `npm run intake -- feedback <issue number>` (or a saved issue body: `npm run intake -- feedback <file>`). It takes
   proposals only, into `docs/REVIEW-PROPOSALS.md`, never a decision on a clip: a clip the owner agrees is off, the
   owner flags (`npx m3a review flag <ref> --note '...'`).

## What doesn't work yet: don't ask it of testers

- **Sending clips to the owner.** The hosted intake is deployed (a Cloudflare Worker, D156, D157), but sending to it
  takes a clone of this repository, a GitHub sign-in on its contributor page and a paired key (CONTRIBUTING.md's
  "Where the queue is"). Without them `m3a library submit` only writes to the tester's own `.cache/intake/`, and
  nothing reaches the owner. Ask for the report instead.
- **Installing by name.** `npm install @m3a/tools` fails (404) until npm publishing, and `npx m3a` outside an install
  would run whatever npm holds under the name `m3a` (nobody has claimed it yet, so today it fails).
- **An agent with no shell.** `npm run pack` also writes `.cache/pack/single/m3a.js`, one ES module with the tools
  and the 47 CC0 clips. Its tools work on files kept in memory (`host.files`; `await cli(argv, { files })` runs a
  command line, and recipe.compile's clip and game.json's tiers are read back from there), but it has no three.js and
  no `@m3a/three` (no `bind(scene)`, no `loadGlb`), and only `tools/bundle/README.md` explains it, a page written for
  this repository. Hand it out after a release (below), to an agent that can read that page.
- **The opt-in sets.** The CC BY and CMU sets need their packs and a `"tiers"` line in game.json: without it, search
  leaves them out and a recipe that names one of their clips refuses. Say so when the task needs a styled walk or a
  CMU take.

## After the owner's GitHub release

A release with the tarballs attached (no npm organization needed) turns setup steps 1 to 3 into one install by URL,
all six packs in one command (each needs the others at its own version; `@m3a/tools` alone fails):

```sh
v=X.Y.Z; u=https://github.com/michaelcrosato/my-3danimations/releases/download/v$v
npm install $u/m3a-{core,sensors,io,library,three,tools}-$v.tgz three@0.182.0
```

Still to check on the first real release: that npm follows GitHub's redirect to the asset. The owner's steps:

1. Tag `vX.Y.Z` on `main`, signed in as the owner (a session's git can't push tags), ideally after the `v*` tag
   ruleset (`tools/bundle/README.md`, Publishing, step 5).
2. In a clean checkout of the tag: `npm ci && npm run pack -- --check --publishable`.
3. `gh release create vX.Y.Z --verify-tag --draft --title "m3a X.Y.Z" .cache/pack/m3a-*.tgz .cache/pack/single/m3a.js`,
   then publish the draft.

## After npm publishing (O2)

`tools/bundle/README.md`'s Publishing section has the owner's eight steps. After them, setup is one line, and the
repository's URL or its raw `llms.txt` is all a tester needs:

```sh
npm install @m3a/tools @m3a/three three@0.182.0
```

The skill and the manual ship inside `@m3a/tools` as before; the MCP line stays
`claude mcp add m3a -- npx -c "m3a mcp"` (`npx m3a` would still fetch the unclaimed name `m3a`, not `@m3a/tools`).
README.md, llms.txt and this page then drop the clone-and-pack route.
