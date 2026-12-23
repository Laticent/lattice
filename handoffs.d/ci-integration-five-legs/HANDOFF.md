---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: ci/integration-five-legs
pr: 4521
role: worker
desk: none
tags: []
line: five-legs
state: working
updated: 2026-12-23T23:58:07Z
budget: 0 agent runs (Opus)
goal: integration tier in five queue legs (owner pick)
waits_on: none
unblocks: none
---

## Where it stands
ef367e7: five legs, name and SHARD by job-total, caps unchanged, test pins it. Draft #4521.

## Open questions
None.

## Next steps, in order
1. **P1 · checker, CI, card**
   - why: owner's pick, CC event 52394fbe
   - where: PR 4521
   - done when: card posted, card ready sent
   - evidence: gate test, queue run
   - verify: gh api runs jobs

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
