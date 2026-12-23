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
updated: 2026-12-23T02:41:44Z
budget: 1 agent run (Opus)
goal: reset all 18 route budgets, soft at measured on main, ceiling 10% above
waits_on: none
unblocks: none
---

## Where it stands
One commit: the rebaseline tool reset all 18 metrics on main 6de1ed0f (ledger, history row, 291 folded route-budget.d files, regenerated requirements page). Gate passes locally, 50/50 unit tests pass. Draft PR #4488 is open; a checker is reviewing it.

## Open questions
None.

## Next steps, in order
1. **P1 · Checker review, then the card**
   - why: CI gate data needs a checker and a card
   - where: PR #4488
   - done when: card posted, command center told
   - evidence: CI docs-build route-budget summary green
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
