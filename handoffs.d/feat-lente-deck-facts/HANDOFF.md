---
title: 🔭 Lente B2
owner: John Luke Picard · session_01DPMMjGFvyHBy25SDXrTHwf
branch: feat/lente-deck-facts
pr: 4141
role: worker
desk: none
tags: []
line: lente-build
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:12:52Z
budget: 0 agent runs (Opus)
goal: PR 7 of
waits_on: none
unblocks: none
---

## Where it stands
F1 committed (c422de7): lib/core/deck-facts.mjs catalog, five answer states, pinning, setting(key), raw, deck facts from the front matter; the lockfile and its build:check step. 16 tests, failing arms shown. Next: F2, own and resolved slide facts through the Doc's facts hook.

## Open questions
None.

## Next steps, in order
1. **P1 · F2 own and resolved slide facts**
   - why: one reader per slide fact (§2.2)
   - where: lib/core/deck-facts.mjs, lente-host
   - done when: F2 proofs in §7 pass
   - evidence: corpus equality, carry repro
   - verify: node --test the facts tests
2. **P2 · F3 to F6** in order, one commit each

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
