---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: chore/unit-weights-rebless
pr: 4512
role: worker
desk: none
tags: []
line: unit-weights
state: working
updated: 2026-12-23T18:23:30Z
budget: 0 agent runs (Opus)
goal: re-bless the unit shard weights, with before/after legs
waits_on: none
unblocks: none
---

## Where it stands
Merge-queue unit shard 1/2 hit its 20-min cap on #4504 (run 51396502964), no test failed. Today's CI (32 queue, 31 PR runs):
queue test steps 464 vs 482 s mean (balanced); shard 1's job is ~90 s longer because it alone runs build:check:all (113 s).
PR legs: 1/4 tests 293 s vs 233-248 (1.16x mean). 425 of 1,270 unit files have no weight (median 0.8 s); 3 keys are stale.
The timed-out leg was a slow runner (setup steps 1.3-1.7x). Timing every file alone (CI=true LATTICE_TEST_NO_CACHE=1) into
the scratchpad's unit/times.tsv, then --bless.

## Open questions
None.

## Next steps, in order
1. **P1 · bless the weights from the per-file timings**
   - why: 425 unweighted files skew the 4-leg plan
   - where: test/unit/shard-weights.json, via --bless
   - done when: PR legs within 15% of their mean
   - evidence: before/after leg test-step times from CI
   - verify: shard-tests unit tests pass; CI leg times
2. **P2 · queue-timeout options to the CC**
   - why: shard 1 alone runs build:check:all
   - where: ci.yml unit job (owner's call)
   - done when: options sent with numbers
   - evidence: today's leg step times
   - verify: the CC has them

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
