---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: chore/studio-smoke-under-14
pr: 4497
role: worker
desk: none
tags: []
line: ci-speed
state: working
updated: 2026-12-23T11:51:28Z
budget: 0 agent runs (Opus)
goal: studio-smoke ≤14 min, cap held at 20
waits_on: CI on
unblocks: none
---

## Where it stands
Owner picked two runners (event 23a6b14c). Built: studio-smoke is a 2-leg matrix, `--shard=K/2`, cap 20, artifact per leg. Partition proven locally: 110 + 109 = 219, no overlap, union equals the full list. Plan reviewed by checker a6f953af04bd88358.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, then code review and card**
   - why: slow runner hit the cap on #4494
   - where: ci.yml job studio-smoke
   - done when: both legs green, each ≤14 min
   - evidence: per-leg step times on #4497
   - verify: run jobs API; --shard --list

## Gotchas met
- `E2E_SHARD` (the nightly's time-balanced legs) uses full-suite weights and splits the @smoke subset 81/138; plain `--shard` splits it 110/109 by count, balanced in time (622/589 test-seconds).
- A decision note needs `status:` + `summary:` front matter, or the pre-push build-check fails.

## Do not
- Push to a branch another session holds (HARD RULE #31).
