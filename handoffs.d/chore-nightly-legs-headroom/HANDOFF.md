---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: chore/nightly-legs-headroom
pr: 4502
role: worker
desk: none
tags: []
line: ci-speed
state: working
updated: 2026-12-23T13:57:13Z
budget: 0 agent runs (Opus)
goal: no nightly leg cut at the 45-min step
waits_on: a probe run on the branch
unblocks: none
---

## Where it stands
Owner picked 16 legs (event 274fa175). Built: matrix 1..16, LEGS 16, weights re-blessed from 12-20..12-23 (old names from the #4403 rename dropped). Partition: 5,386 tests, union equal, 0 duplicates; planned 26.3 min a leg.

## Open questions
None.

## Next steps, in order
1. **P1 · probe run, checker, card**
   - why: a leg hits 45 min most nights
   - where: studio-e2e-nightly.yml matrix
   - done when: next nightly, no leg cut
   - evidence: E2E_SHARD=K/N --list union
   - verify: the next scheduled run

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
