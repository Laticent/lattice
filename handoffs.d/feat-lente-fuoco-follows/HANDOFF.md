---
title: 🔭 Lente B2
owner: John Luke Picard · session_01DPMMjGFvyHBy25SDXrTHwf
branch: feat/lente-fuoco-follows
pr: 4136
role: worker
desk: none
tags: []
line: lente-build
state: working
updated: 2026-12-13T18:05:19Z
budget: 0 agent runs (Opus)
goal: PR 5 of
waits_on: S13 waits on PR 4 (S10) merging
unblocks: none
---

## Where it stands
S12 committed (b1575e8): hub `land`, deck outline carries Lente's land, rail and map picks by id. Fuoco, deck-outline and StudioMap suites green; failing arm proven. Next: the 123-slide bench, main against this branch (tools/studio-sync-bench.mjs).

## Open questions
None.

## Next steps, in order
1. **P1 · S12 Fuoco follows Lente**
   - why: Lente owns ids and landing (§10)
   - where: fuoco hub, deck outline, rail, map
   - done when: land applied, picks carry ids
   - evidence: hub suite; 123-slide table
   - verify: vitest on fuoco and studio
2. **P2 · PR 7, S8f deck facts build** on its own branch from main
3. **P3 · S13 Compose and derived addresses** once PR 4 merges

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
