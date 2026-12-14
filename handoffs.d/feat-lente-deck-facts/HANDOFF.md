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
updated: 2026-12-14T03:22:57Z
budget: 0 agent runs (Opus)
goal: PR 7 of
waits_on: none
unblocks: none
---

## Where it stands
F1 (c422de7), F2 (25e52c03), F3 (b7fbb360) committed. F3: derived folds per lens (written and shown), uses(), the agent and rehearsal word counters onto the linter's, tools read deck class: last-wins. Next: F4, the host API and watch() (draft: scratchpad f4.mjs.txt), plus the facts rows in test/benchmark/lente-bench.mjs.

## Open questions
None for the owner yet. As-built choices to record in the PR body and note §7 at the end:
- `slide.role` is not built: the note names it without a meaning. Adding it later is additive.
- F2's two deletions (`slideClassDirectives` in class-directive-scan.mjs; `commentClassReader` in lente/suggest.ts) touch files PR 4 (A3) holds: lint-core.js and lente/index.ts. Do them after PR 4 merges (relay rule 9).
- `proseWordCount` moved to lib/core/prose-words.js (lint and facts share one copy); variants come from a new generated seam, lib/core/component-variants.generated.js.
- studio-store's slideCount stays (F4 named it): moving the Studio's startup count onto deck-facts would ship every facts reader at startup; it already reads Lente's pages.
- Route budget: measure once before the card (docs/scripts/measure-route-base.sh); lente-host grew by the facts delegators only.

## Next steps, in order
1. **P1 · F4 host API and watch()**
   - why: one API, stated listener rules (§4)
   - where: lib/core/deck-facts.mjs
   - done when: F3 proofs in §7 pass
   - evidence: fold tests, failing arms
   - verify: node --test the facts tests
2. **P2 · F5 to F6** in order, one commit each

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
