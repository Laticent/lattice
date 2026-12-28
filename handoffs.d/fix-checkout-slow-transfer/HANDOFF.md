---
title: "🧪 CI checkout: sparse checkout + nightly tracking (PR 2)"
owner: John Luke Picard · session_01DPMMjFVby9EeHcBriDj1gK
branch: fix/checkout-slow-transfer
pr: 4691
role: worker
desk: none
tags:
  - line:checkout-stall
line: checkout-stall
state: working
updated: 2026-12-28T12:00:52Z
budget: 1 agent run (Opus)
goal: a crawling checkout fetch aborts in 60 s and retries
waits_on: none
unblocks: none
---

## Where it stands
3a49340d raises GIT_HTTP_LOW_SPEED_LIMIT to 1000000 in 46 workflows, with the guard test and gotcha. One checker reviewed it; 3 doc items fixed. Draft #4691 is waiting on CI.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4691 green and card it**
   - why: the owner picked the guard alone
   - where: PR 4691
   - done when: CI green, card posted, card ready sent
   - evidence: claim 4 checkout times on the PR's run
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
