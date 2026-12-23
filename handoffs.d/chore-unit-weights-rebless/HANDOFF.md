---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: chore/unit-weights-rebless
pr: none yet
role: worker
desk: none
tags: []
line: chore-unit-weights-rebless
state: working
updated: 2026-12-23T18:16:41Z
budget: 0 agent runs (Opus)
goal: re-bless test/unit/shard-weights.json as ci.yml documents, with before/after leg numbers; bring options if the queue timeout needs a job change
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
   - why: 425 unweighted files skew the 4-leg PR plan; the doc says re-bless past 15%
   - where: test/unit/shard-weights.json via `node tools/shard-tests.js --weights test/unit/shard-weights.json --bless times.tsv`
   - done when: the 2- and 4-leg plans are max/mean ~1.00 and CI legs on the PR balance
   - evidence: before/after leg test-step times from CI
   - verify: shard-tests unit tests pass; CI leg times
2. **P2 · options to the command center for the queue timeout** (shard 1 carries build:check:all; seed the plan, or move the check): a CI job change, owner's call

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
