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
updated: 2026-12-15T14:33:08Z
budget: 0 agent runs (Opus)
goal: PR 7 of
waits_on: none
unblocks: none
---

## Where it stands
Main merged in at 3f1ad9435 (the quality baseline conflicted). The owner approved one independent lib/core review (cap 21). It found 8 items; cf4ff1739 fixes them (CLI entry from any path, facts against the engine's deck class and resolved component, the lock's three gaps, watcher throws, fence and image readers, `full` in deck.lenses, `uses` usage error) and reverts the agenda's `divider light` skip, which disagreed with the numbered dividers (followups.d/4141-p2-divider-light-sections.md). Bench within every gate on a quiet machine. Next: CI, the render slice at head, the grader's regrade, the card.

## Open questions
None for the owner yet. As-built choices to record in the PR body and note §7 at the end:
- `slide.role` is not built: the note names it without a meaning. Adding it later is additive.
- F2's two deletions (`slideClassDirectives` in class-directive-scan.mjs; `commentClassReader` in lente/suggest.ts) touch files PR 4 (A3) holds: lint-core.js and lente/index.ts. Do them after PR 4 merges (relay rule 9).
- `proseWordCount` moved to lib/core/prose-words.js (lint and facts share one copy); variants come from a new generated seam, lib/core/component-variants.generated.js.
- studio-store's slideCount stays (F4 named it): moving the Studio's startup count onto deck-facts would ship every facts reader at startup; it already reads Lente's pages.
- style-loader `warm` stays (F5 named it): the facts estimate needs a module's tags too (the chart module wants the `svg` the engine draws), so it would stop prefetching charts that the class-word hint prefetches. A hint and an estimate answer different questions; replacing one with the other made prefetch worse.
- Route budget: CI measured +130 eager gzip bytes on the Studio route (lente-host, class-directive-scan, meta-door); declared in docs/route-budget.d/4141-lente-deck-facts.md.
- Export bytes: only the `.lattice` manifest title moves (comment on the PR, before/after); the desk takes the merge question as the sign-off.

## Owner answers
- The `type() + 4 watched facts` gate: "Split it (Recommended)". The keystroke keeps its own 4.5 ms, the facts' share gets 0.6 ms. Answered through the command center (session_01DPMMjEdJoA1BcdPpUq9DMd), relayed by the desk on 2026-12-14; applied in the bench and note §6.

## Next steps, in order
1. **P1 · the card**
   - why: merge ask carries a graded card (#28)
   - where: PR #4141
   - done when: card posted, `card ready` sent
   - evidence: checker grade, CI green
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
