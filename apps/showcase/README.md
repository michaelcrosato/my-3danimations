# The showcase

m3a for people who don't write code (WP-F.24): one scrolling page that shows what the package does and asks the
visitor to judge what the sensors can't. Phone first (390x844, touch); on a desk the stage fills the left and the page
scrolls on the right. Every number on it is a reply of the page's own m3a tools.

- `npm run showcase` serves it with live reload; `npm run showcase -- build` writes `apps/showcase/dist`;
  `npm run showcase -- preview` serves that build. `npm run showcase -- package [--out <dir>] [--checker <path>]`
  makes 52in1's catalogue package (`dist/showcase-package/` by default): the page in `games/m3a-v<version>/` and three
  covers in `covers/m3a/` (1920x1440 JPEG, quality 90: the stage playing, the graph driven, a search), the folder held to
  the catalogue's limits; with `--checker` it runs 52in1's `lib/hub/catalogue-check.mjs` on it, offline. `--out` may
  hold other games: once the build has succeeded it replaces its own `games/m3a-v<any version>/` and `covers/m3a/` and
  touches nothing else (a failed build changes nothing).
- `npm run e2e -- showcase` builds it into `.cache/showcase-site`, serves it under `/games/m3a-test/` alone and drives
  it at a phone's viewport and on desks; its screenshots go to `check-output/showcase/`. T1 runs its unit tests (the
  feedback text, the library cut, the head's catalogue block).

## What it shows

1. **The stage** (the gallery's `Stage`, orbit view: drag to turn), a character picker (`gen-1`, `gen-2`, `gen-18`,
   `gen-19`: heroic, bulky, child, tall; never the chibi or chest-less seeds), play and pause, the rate.
2. **What the agent reads** of the clip playing: its catalog row, `describe`, `metrics` with its findings, and what it
   should show in plain words (the review cards' `shows()`).
3. **The best of the library:** `game.json`'s twelve clips, `MESH2MOTION/Dance_Charleston` first; the build fails unless
   each measures PASS or WARN. Each card plays its clip and takes the visitor's verdict.
4. **Drive it:** `demo/Showcase_Locomotion.json`, driven live by graph.sim's own stepper: a pace slider (stand, walk,
   run: a blend), Jump, Punch, Wave, Get hit, Fall and Start again; the states, the clips with their weights, and what
   happened (states entered, the blend's clip, the jab's measured strike). Its graph.validate reply and graph.sim's run
   of `demo/Showcase_Run.json` (the same buttons in 15 s) show below; the build fails unless they pass and don't fail.
   The clips carry no hit events, so graph.sim says no hit window opens, and the page says it as graph.sim does.
5. **Push it until the sensors object:** `spec/recipes/Big_Walk.json` compiled at 1 to 4 times the swing (PASS at 1,
   FAIL at 4).
6. **Search** the way an agent does, rows measured and playable.
7. **How it works:** find, fit, wire, check, ship, each with its command.
8. **Your verdict:** Looks right or Looks off and a note (280 characters) on each card, kept in this browser under
   `m3a:showcase/verdicts` (a mark made on a clip whose motion has changed since is dropped). It goes as a new GitHub
   issue (a link, no labels, under 6,000 characters; past that the visitor copies the text) or copied: the lists in
   words, then an m3a.review/1 file with **no decisions** and a task proposal per clip that looks off: its
   `SET/Name@hash12` ref in backticks, "(a showcase visitor: looks off)", then the note (one line, no control or
   format character, no backtick). The owner takes it in with `npm run intake -- feedback <issue number>`. Anyone can
   open or edit the issue, so the intake refuses a file with any decision or more than 50 proposals, and a proposal
   that isn't a task in exactly that form, runs past 600 characters, holds a control or format character, or names no
   library clip. It ignores the file's `by` and `date`, so each task is a showcase visitor's dated the day it is taken
   in, and escapes each note so that, wherever its lines wrap, it renders as plain text in its own list item (no
   heading, list, HTML, link or emphasis). It writes these tasks to `docs/REVIEW-PROPOSALS.md` and nothing else. 52in1's
   thumbs rate the tool as a whole.
9. **Use it with your agent:** the repository and llms.txt, and a prompt that installs from a clone (docs/TESTING.md)
   until the packages are on npm.
10. **Credits** from `license.check` on `game.json`'s clips (100STYLE's CC BY 4.0 credit among them, its source and
    its license linked, what m3a changed said, and that the recipe exaggerates one), three.js's MIT notice with a link
    to its license (the build keeps its `@license` comment in the bundle), m3a's MIT, the stamp.

## How it is built

- **The library it carries** (`vite.config.ts`): the CC0 default pack whole (`MESH2MOTION`, `QUATERNIUS_3D2DGE`,
  `QUATERNIUS_SHARDFALL`, so search finds what an agent's default library has), `STYLE100` and `STYLE100_RUN` cut to
  the clips the page uses (their catalog rows cut to match), never CMU's, no rigs. Before it builds, Node checks the
  whole library against its lock, each clip the page uses, and the tools' verdicts above; the page's own library checks
  nothing again. Clip files are carried compacted (the same tokens, so the same values bit for bit). About 3.6 MB in 8
  files.
- **52in1's rules:** the catalogue's tags and the `game-lines` block first in `<head>`, every line the visitor reads in
  that block (`src/lines.ts` follows `?lang=` and shows the test languages), nothing fetched from another site, every
  link out in a new tab, no root-absolute path, storage keys under `m3a:` (never cleared whole).
- **Console:** `__M3A_TOOLS__` (every m3a tool on the page's host) and `__m3a`: `state()`, `open(id, { t })` (held at
  t), `drive("speed", v)`, `trigger(name)`, `reset()`, `frame()` (a frame read back), `hash()` (the bones' proof hash,
  as Node's), `recipe(amount)`, `search(q)`, `feedback()`, `measured()`, `checks()`.
