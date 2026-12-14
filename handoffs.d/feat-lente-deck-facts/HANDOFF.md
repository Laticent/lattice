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
updated: 2026-12-14T12:47:01Z
budget: 0 agent runs (Opus)
goal: PR 7 of
waits_on: the owner's answer on the speed gate;
unblocks: none
---

## Where it stands
All six slices committed: F1 c422de7, F2 25e52c03, F3 b7fbb360, F4 1d067c36, F6 2f33b7c5, F5 9fbadb07. Every §6 bench gate within; `type() + 4 watched` at 1,000 slides sits at 4.45 of 4.5 ms (thin). Audit: the estimate misses 4,694 modules over 445 decks (hint 6,325). 114 sampled slides pixel-identical. Next: PR body, then the after-#4137 work (dispatch lines, deferred deletions), then the card.

## Open questions
None for the owner yet. As-built choices to record in the PR body and note §7 at the end:
- `slide.role` is not built: the note names it without a meaning. Adding it later is additive.
- F2's two deletions (`slideClassDirectives` in class-directive-scan.mjs; `commentClassReader` in lente/suggest.ts) touch files PR 4 (A3) holds: lint-core.js and lente/index.ts. Do them after PR 4 merges (relay rule 9).
- `proseWordCount` moved to lib/core/prose-words.js (lint and facts share one copy); variants come from a new generated seam, lib/core/component-variants.generated.js.
- studio-store's slideCount stays (F4 named it): moving the Studio's startup count onto deck-facts would ship every facts reader at startup; it already reads Lente's pages.
- style-loader `warm` stays (F5 named it): the facts estimate needs a module's tags too (the chart module wants the `svg` the engine draws), so it would stop prefetching charts that the class-word hint prefetches. A hint and an estimate answer different questions; replacing one with the other made prefetch worse.
- Route budget: measure once before the card (docs/scripts/measure-route-base.sh); lente-host grew by the facts delegators only.

## Owner answers
- The `type() + 4 watched facts` gate: "Split it (Recommended)". The keystroke keeps its own 4.5 ms, the facts' share gets 0.6 ms. Answered through the command center (session_01DPMMjEdJoA1BcdPpUq9DMd), relayed by the desk on 2026-12-14; applied in the bench and note §6.

## Next steps, in order
1. **P1 · after #4137 merges: wire and delete**
   - why: those files are A3's (relay rule 9)
   - where: lattice.js, lint-core.js, lente/index.ts
   - done when: facts/css dispatched, deletions done
   - evidence: changeset; deletion tests green
   - verify: lattice facts on a fixture deck
2. **P2 · the card**: one card checker, then `npm run card`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
