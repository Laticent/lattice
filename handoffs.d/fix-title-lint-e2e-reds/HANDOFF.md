---
title: 🧪 Flake ·
owner: John Luke Picard · session_01DPMMjEvRgdLLZL6gqE1uxC
branch: fix/title-lint-e2e-reds
pr: 4150
role: worker
desk: none
tags: []
line: title-lint-e2e-reds
state: working
updated: 2026-12-13T19:43:19Z
budget: 0 agent runs (Opus)
goal: three docs e2e reds on main since
waits_on: owner A/B/C, compose title row
unblocks: none
---

## Where it stands
- plugin-admission.spec.ts:253: product regression, fixed (f12243c5). The Playground editor now points its own boundary parser at the host's admission. Failing arm, 10x alone and 4x5 under load are all done on desktop.
- pane-lint.spec.ts:47: intended by #4071. The spec's panes now carry record titles (88b018a6). Green.
- compose-empty-deck.spec.ts:159: root-caused. #4071's title row (30px) sits in the reserved empty-deck bar, so a pasted deck with a heading hides it and moves up 30px. first-pane.spec.ts:168 has the same cause (confirmed by hiding the row). Waiting on the re-ask.

## Open questions
- Compose title row, re-asked 2026-12-13 through the Flake Desk: C (row joins the bar's first row, no height; recommended), B (accept a 30px jump on the first letter) or A? B, built and measured, turns compose-empty-deck.spec.ts:190 red (first letter 160.2→190.2 desktop, 203.4→233.4 phone). Diff kept in the scratchpad.

## Owner answers
- 2026-12-13, command center session_01DPMMjEdJoA1BcdPpUq9DMd, event 16e02397-402a-46e1-b218-40fc5ff0b021: "B: hide row while blank". Built; it breaks the nothing-moves test, so re-asked with the measurement.

## Next steps, in order
1. **P1 · compose-empty-deck paste red**
   - why: red on main
   - where: compose-empty-deck:159, first-pane:168
   - done when: green on desktop and mobile per the owner's pick
   - evidence: failing arm, 10x alone, 4x5 under load
   - verify: both specs, desktop + mobile
2. **P2 · PR, CI, raise loop, card**

## Gotchas met
- The Playground lint core is at /playground/esm/lint.js. lintSource swallows errors, so probe in a real browser.

## Do not
- Push to a branch another session holds (HARD RULE #31).
