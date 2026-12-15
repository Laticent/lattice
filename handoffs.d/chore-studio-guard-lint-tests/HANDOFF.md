---
title: 🧪 Studio PR guard
owner: John Luke Picard · session_01DPMMjDupSa4gsFnx5xKgsy
branch: chore/studio-guard-lint-tests
pr: 4260
role: worker
desk: none
tags: []
line: studio-pr-guard
state: working
updated: 2026-12-15T14:08:43Z
budget: 0 agent runs (Opus)
goal: tag
waits_on: none
unblocks: none
---

## Where it stands
0063f5da3 tags pane-lint:51, plugin-admission:257, compose-empty-deck:159 @smoke (210 to 213). Local 9/9 alone, 15/15 under load. PR #4260 CI running; test-fail check PR #4259 reverts #4150, should go red on the three.

## Open questions
None.

## Next steps, in order
1. **P1 · Card and ask**
   - why: owner wants it landed this week
   - where: PR #4260, PR #4259
   - done when: #4260 green, #4259 red, card up
   - evidence: run links in the PR body
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
