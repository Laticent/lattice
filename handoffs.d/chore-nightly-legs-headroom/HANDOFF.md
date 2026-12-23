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
updated: 2026-12-23T13:47:28Z
budget: 0 agent runs (Opus)
goal: no nightly leg cut at the 45-min step
waits_on: owner pick on
unblocks: none
---

## Where it stands
Decision note `engineering/decisions/2026-12-23-nightly-legs-headroom.md` measures the cause (runner speed: slow-runner legs 67-82 test-min, fast 53-59, suite 815 vs 850 planned). ❓ card on #4502; `ask #4502` sent. Recommend 16 legs.

## Open questions
None.

## Next steps, in order
1. **P1 · build the picked leg count**
   - why: a leg hits 45 min most nights
   - where: studio-e2e-nightly.yml matrix
   - done when: next nightly, no leg cut
   - evidence: E2E_SHARD=K/N --list union
   - verify: the next scheduled run

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
