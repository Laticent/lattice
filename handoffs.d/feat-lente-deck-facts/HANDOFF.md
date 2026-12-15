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
updated: 2026-12-15T07:00:12Z
budget: 0 agent runs (Opus)
goal: PR 7 of
waits_on: none
unblocks: none
---

## Where it stands
CI's first build (0398d1f8) failed three gates, all from this PR; 462aad58 fixes them: CJS default imports for prose-words in the Studio, the quality ratchet (one child-command table in lattice.js, parseArgs in facts/css, split complex functions; baseline blessed down only), and a route-budget.d entry for the Studio's bytes (+133 B at 04337857, after the default-import interop). Local evidence so far: render slice green (1,872 tests), venue strict green, CI golden-diff "no visual changes"; local regress drifts against runner-blessed goldens, and the worst (themes/palette-audit, 0.76%) renders pixel-identical to main here at 96 dpi on all 151 pages, so the drift is main's. Next: CI green, then the checker and the card.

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
