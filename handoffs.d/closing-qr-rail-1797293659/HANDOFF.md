---
title: Closing QR audit and dock
owner: John Luke Picard · session_01DPMMjGdtpN9ZGQo5erzcE7
branch: claude/closing-qr-rail-1797293659
pr: 4242
role: worker
desk: none
tags: []
line: closing-qr-rail-1797293659
state: working
updated: 2026-12-15T04:11:08Z
budget: 3 agent runs (Opus)
goal: one QR placement contract (the dock) for closing and divider, all of plan A in
waits_on: owner sign-off on the 4-module quiet zone renders
unblocks: none
---

## Where it stands
All of plan A is on #4242 at e12aa4b: the dock, the checker's fixes, the lede-page split keeping code and eyebrow,
the 4-module quiet zone, `check:jank --variant` with a jank-sweep arm, docs and the demo deck. CI green on e12aa4b.
Owner signed off the dock renders; the quiet-zone renders wait for sign-off (audit report, section "For sign-off").
Local evidence run (test:integration:pr, venue --strict, regress) in progress; then one grader checker and the card.

## Open questions
- Owner sign-off on the 4-module quiet zone (asked once; renders in https://claude.ai/artifact/DxVQN5BYWe4hvGqBmZEqS1).

## Next steps, in order
1. **P1 · Finish the evidence run and post the card**
   - why: HARD RULE #28, the merge ask needs a graded card on the PR
   - where: .scratch/qr-audit/ev-*.log; engineering/workflow/pre-merge-card.md
   - done when: card posted on #4242 and `card ready #4242 <sha>` sent to the command center
   - evidence: integration, venue --strict and regress logs green
   - verify: npm run queue:precheck exits 0

## Gotchas met
- A push does not run CI here: add the `ci:run` label once per completed item.
- Full-unit pre-commit hook takes ~17 min on a lib/core change; run long commit chains with a 2h background timeout.
- `family-conformance.test.js` forbids `:is([data-family…])`; use `:where(…)`.
- `seam.baseline.json` keys declared seams by selector: renaming a selector needs its entry renamed.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge: the owner types `merge #4242`.
