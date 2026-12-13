---
title: 🧪 Flake · #4071 title-lint e2e reds
owner: John Luke Picard · session_01DPMMjEvRgdLLZL6gqE1uxC
branch: fix/title-lint-e2e-reds
pr: none yet
role: worker
desk: none
tags: []
line: fix-title-lint-e2e-reds
state: working
updated: 2026-12-13T18:58:18Z
budget: 0 agent runs (Opus)
goal: three docs e2e reds on main since #4071 (5d245d5), each fixed at its root
waits_on: owner A/B/C on the compose-empty-deck paste test (asked via the Flake Desk)
unblocks: none
---

## Where it stands
- plugin-admission.spec.ts:253: product regression, fixed (f12243c5). The Playground editor now points its own boundary parser at the host's admission. Failing arm, 10x alone and 4x5 under load are all done on desktop.
- pane-lint.spec.ts:47: intended by #4071. The spec's panes now carry record titles (88b018a6). Green.
- compose-empty-deck.spec.ts:159: root-caused. #4071's title row (30px) sits in the reserved empty-deck bar, so a pasted deck with a heading hides it and moves up 30px. Waiting on the owner's answer.

## Open questions
- compose paste: A (the spec and the note follow), B (hide the row on a blank deck) or C (redesign the row into the bar's first row)? Asked 2026-12-13 through the Flake Desk.

## Next steps, in order
1. **P1 · compose-empty-deck paste red**
   - why: red on main
   - where: docs/e2e/compose-empty-deck.spec.ts:159, docs/src/components/studio/ComposeView.tsx (title row), engineering/decisions/2026-11-17-compose-empty-deck.md §4
   - done when: green on desktop and mobile per the owner's pick
   - evidence: failing arm, 10x alone, 4x5 under load
   - verify: cd docs && npx playwright test --project=desktop --retries=0 --trace off e2e/compose-empty-deck.spec.ts
2. **P2 · PR, CI, raise loop, card**

## Gotchas met
- The Playground lint core is at /playground/esm/lint.js. lintSource swallows errors, so probe in a real browser.

## Do not
- Push to a branch another session holds (HARD RULE #31).
