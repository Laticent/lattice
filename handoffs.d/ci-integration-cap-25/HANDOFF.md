---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: ci/integration-cap-25
pr: 4526
role: worker
desk: none
tags: []
line: integ-cap-25
state: working
updated: 2026-12-24T14:11:28Z
budget: 0 agent runs (Opus)
goal: one 25-min cap on every integration leg (owner pick)
waits_on: none
unblocks: none
---

## Where it stands
1df8073: timeout-minutes 25 flat; gate test pins it (fails on main). Draft #4526.
Usage 97%: checkpointed per CC; keep working.

## Open questions
None.

## Next steps, in order
1. **P1 · checker, CI, card**
   - why: owner's pick, CC event 849f9698
   - where: PR 4526
   - done when: card posted, card ready sent
   - evidence: gate test, first five-leg runs
   - verify: gh api runs jobs

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
