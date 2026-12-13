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
updated: 2026-12-13T21:34:02Z
budget: 0 agent runs (Opus)
goal: three docs e2e reds on main since
waits_on: none
unblocks: none
---

## Where it stands
- plugin-admission.spec.ts:253: product regression, fixed (f12243c5). The Playground editor now points its own boundary parser at the host's admission. Failing arm, 10x alone and 4x5 under load are all done on desktop.
- pane-lint.spec.ts:47: intended by #4071. The spec's panes now carry record titles (88b018a6). Green.
- compose-empty-deck.spec.ts:159 and first-pane.spec.ts:168: fixed per the owner (af37c7f). The title field moved from the slide bar into the layout menu. 100 e2e runs green across 5 projects. Repeat green: 30/30. Under load: 15/15. Unit failing arm and 5 green runs. Screenshots taken at 1440, 820 and 390.

## Open questions
None.

## Owner answers
- 2026-12-13, command center session_01DPMMjEdJoA1BcdPpUq9DMd, event 16e02397-402a-46e1-b218-40fc5ff0b021: "B: hide row while blank". Built; it breaks the nothing-moves test, so re-asked with the measurement.
- 2026-12-13, command center event 6310818d-01a0-4b76-afef-cb0c76c62913: "move it into the slide editor popup where you select variants and modifiers". Built in af37c7f.

## Next steps, in order
1. **P1 · ready for review, CI green** (checker done: 4 findings fixed)
   - why: a multi-file Studio change
   - where: #4150
   - done when: checker clean, CI green
   - evidence: checker report, CI
   - verify: PR checks
2. **P2 · raise loop, then the card**

## Gotchas met
- The Playground lint core is at /playground/esm/lint.js. lintSource swallows errors, so probe in a real browser.

## Do not
- Push to a branch another session holds (HARD RULE #31).
