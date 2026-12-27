---
title: "🧪 CI checkout: abort-and-retry a stalled fetch"
owner: John Luke Picard · session_01DPMMjEgeiHhhTr4iwV6E6R
branch: fix/checkout-stall-abort
pr: 4631
role: worker
desk: none
tags: []
line: fix-checkout-stall-abort
state: working
updated: 2026-12-27T21:44:25Z
budget: 1 agent run (Opus), checker a7dcc07e904e1072a
goal: a stalled checkout fetch aborts at 60 s and checkout retries (PR 1 of 2, owner event ef560f2f)
waits_on: none
unblocks: none
---

## Where it stands
3f6d5a1c: GIT_HTTP_LOW_SPEED_LIMIT=1000 / TIME=60 in the top-level env of all 44 workflows with a checkout, a unit test guarding it, a gotcha entry. Forced-stall proof done locally (harness in the session scratchpad; outputs in the PR body). Checker reviewed the plan and diff; its 4 should-fix items are fixed. PR #4631 is ready and CI is running.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, checkout times, card**
   - why: the owner's merge needs a graded card
   - where: PR #4631
   - done when: card posted and `card ready #4631 <sha>` sent to the command center
   - evidence: checkout step durations from this PR's CI vs the 16 s median / 20 s p95
   - verify: `npm run queue:precheck` exits 0, then `npm run card`
2. **P2 · PR 2: per-job sparse checkout + nightly checkout-duration tracking**
   - why: the owner's "both extras", second PR, after PR 1 is carded
   - where: new branch from main
   - done when: carded, `card ready` sent
   - evidence: before/after checkout time and bytes per changed job; each changed job green
   - verify: reuse existing nightly/report tooling (#15)

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
