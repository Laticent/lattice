---
title: 📏 Size budgets · recalibrate soft = today, ceiling +10%
owner: John Luke Picard · session_01DPMMjGZad7PEejqT7mMXTe
branch: chore/route-budget-recalibrate
pr: 4488
role: worker
desk: none
tags: []
line: route-budget-reset
state: working
updated: 2026-12-23T02:39:34Z
budget: 1 agent run (Opus)
goal: reset all 18 route budgets to soft = measured on main, ceiling = soft x 1.10, via the rebaseline tool
waits_on: none
unblocks: none
---

## Where it stands
One commit: the rebaseline tool reset all 18 metrics on main 6de1ed0f (ledger, history row, 291 folded route-budget.d files, regenerated requirements page). Gate passes locally, 50/50 unit tests pass. Draft PR #4488 is open; a checker is reviewing it.

## Open questions
None.

## Next steps, in order
1. **P1 · Checker review, then the card**
   - why: it touches a CI gate's data, so it needs one checker (#25) and a card (#28)
   - where: PR #4488
   - done when: the checker has graded and the card is posted; command center told `card ready #4488 <sha>`
   - evidence: CI docs-build route-budget summary green
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
