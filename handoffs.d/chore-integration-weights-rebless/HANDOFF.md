---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: chore/integration-weights-rebless
pr: none yet
role: worker
desk: none
tags: []
line: chore-integration-weights-rebless
state: working
updated: 2026-12-23T23:38:58Z
budget: 0 agent runs (Opus)
goal: integration shard weights re-blessed, every file weighted
waits_on: none
unblocks: none
---

## Where it stands
e55457b: 227 files timed cold, 32 twice (max kept), blessed; plans 1,561 s x4, 1,249 s x5.
The owner picked five queue legs (CC event 52394fbe): that is its own PR, built in a worktree
(/tmp/claude-0/s/146256233251/wt5, branch ci/integration-five-legs).

## Open questions
None.

## Next steps, in order
1. **P1 · draft PR, CI, card**
   - why: routine re-bless, CC relay
   - where: this branch
   - done when: card posted, card ready sent
   - evidence: plans, bless output, CI run
   - verify: shard-tests --list per leg

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
