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
updated: 2026-12-15T10:16:39Z
budget: 0 agent runs (Opus)
goal: PR 5 of
waits_on: the owner, on drawing a composed slide
unblocks: none
---

## Where it stands
S12 done (b1575e8). Main merged in at e3a255364 (the §14 table conflicted). S13 is written but not committed: compose.ts (derived addresses), the cut's composed slides, `broken`, drift, follow-the-retitle in the Reader views panel, demo examples/lens-compose.md; 14 core tests and 36 panel tests pass. Next: the read-only reader preview (the ❓ card's default), then commit S13 and the card.

## Open questions
- Should the Studio draw a view's made-up slide before approval? ❓ card on #4136 (issuecomment-7728472047); default: build the read-only preview of the reader's file in this PR.

## Next steps, in order
1. **P1 · S13 reader preview**
   - why: approve what readers see (§4.3)
   - where: LensesPanel, StudioShell overlay
   - done when: composed slides drawn
   - evidence: e2e and 3-width shots
   - verify: vitest, e2e lenses specs
2. **P2 · commit S13, then the #4136 card** (the PR 5 grader)

## Gotchas met
- #4071 turned 3 docs e2e specs red on main (compose-empty-deck.spec.ts:159). 🧪 Flake session_01DPMMjEvRgdLLZL6gqE1uxC owns the fix: write none here. If S13 changes Compose's title row or the title-missing ranges, message that session first (desk, 2026-12-13 18:30Z).

## Do not
- Push to a branch another session holds (HARD RULE #31).
