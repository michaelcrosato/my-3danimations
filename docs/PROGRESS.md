# Progress

The current state on one screen (at most 40 lines; `npm run doctrine` checks it from WP-0.3). The ledger is
`PLAN.md` §14; decisions are in `docs/DECISIONS.md`.

**Phase:** all eleven built (10 done: G10's commands passed; its confirmation blocked-owner). **Next gate:** none (M4).
**Version:** 0.66.0. **Mode:** ultracode (D83). **Last change:** the hosted intake on Cloudflare, a Worker and D1 (D156).

## Done

- Phases 0 to 3 (G0 to G3 passed, #4 to #7): doctrine, toolchain, CI; spec 2.0-rc; codec; portable math (D33);
  facts, ops, solver, planted feet (D34–D37); the Animator (D38); raster, sheets, metrics, describe, lint (D39–D44).
- Phases 4 to 6 (G4 = M1, G5, G6 passed, #8, #10 to #12): three.js r182, test characters, binding, baking, capture,
  B1 (D45–56); library, licenses, io, search, QA (D59–69); recipes, moves, actions, graphs, sims, B2–7 (D70–77).
- Phase 7 (G7 = M2 passed on run 2, #13, #14): the registry on four surfaces (D92, D93); 20 tools (D95, D96); manual,
  skills (D100); packs, m3a.js, nothing published (D99, D101); contacts the planter holds (D104, D108); D105, D106.
- Phase 8 (G8 passed: its commands, #15; the owner's review, D133): the gallery (WP-8.1); the review queue (8.2a,
  8.2b): the intake store, `m3a review`, its page, the contributor page (D109); previews (WP-8.3); the free tier (D110).
- Phases 9 and 10 (G9's commands passed on run 2, #16; G10's, #17): the intake, its gates, the adopt bot, B8 (9.1);
  sources (9.2); dedup, lineage (9.3); the registry index (9.4) (D112–D114); the consumer proof, the kit (D116).
- The audit (D118, D119); F.1 to F.14 (#20 to #29, D121–D136): contacts, the rate sweep, frozen clips 102 → 17, a
  turn shown once; #32: the advisories, O8's steps 1 and 2 (D138), describe's turns and bends, a body under its floor,
  the engine sheet (D140–D142); #33: rounding, B1's floor, a batch (D143–D146); #36, #37: npm 12, T1 halved (D147–8);
  F.23 to F.27 (D150–D155, #39): the MCP launcher, the showcase (live on 52in1.com/lab), TESTING, m3a.js, a review;
  F.28 (D156): O8 moved to a Cloudflare Worker and D1, tested on Node's SQLite and workerd; 81 review findings fixed.

## Next

- F.28 to merge, then O8's deploy (HANDOFF's first section); testers: `docs/TESTING.md`; the owner's: homepage, batch.

## Blocked on the owner

- G9: O8 deployed on Cloudflare (`services/intake/README.md`, D156: the account, the OAuth app, the secrets are the
  owner's), the contract suite on it, an adoption, the approval of 70% of `G9-run-2/queue.json`. Asked on #16.
- G10: a repo consumes the package or certifies (O9), #17. O2 (D130): the owner tags main, starts publish.yml.

## Last gate

- **G10 = M4's commands passed** (run 1, 95af62d, 8 of 8, `bench/results/gates/G10-run-1/`, D117): TypeScript certified
  (3,662 cases), the consumer proof, pack --check, T2 352 s. Before it, G9 = M3's on run 2 (D115).
