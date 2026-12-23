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
updated: 2026-12-23T19:47:34Z
budget: 0 agent runs (Opus)
goal: re-bless the unit shard weights, with before/after legs
waits_on: none
unblocks: none
---

## Where it stands
Weights re-blessed in 803447a: 1,270 files timed alone (sum 1,895 s vs 2,952 s old; median new/old 0.42 for files
over 3 s, so this sandbox runs well faster than the 2026-11-10 bless). Plans: 2 legs 969/969 s, 4 legs 485 s each,
every file in one leg. Local CI-style run of the 4 legs (contended by the pre-commit suite): 382/381/406/322 s, no
hang-limit kill; one failure is completion.test.js's PowerShell subtest (no pwsh in the sandbox; CI has it).
Next: per-file process ages under a clean run vs the new limits (claim 3), then the PR body, ci.md and CI.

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
