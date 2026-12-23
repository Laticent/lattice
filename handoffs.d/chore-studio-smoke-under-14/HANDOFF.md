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
updated: 2026-12-23T11:45:10Z
budget: 0 agent runs (Opus)
goal: studio-smoke ≤14 min, cap held at 20
waits_on: owner pick on
unblocks: none
---

## Where it stands
Measured (decision note `engineering/decisions/2026-12-23-studio-smoke-time.md`): tests are 73% of a 14.3-min median; one 4-core runner is CPU-saturated at 2 workers; `--shard=K/2` ran 6.0 + 5.7 min locally, 219/219 passed. ❓ card posted on #4497; `ask #4497` sent to the command center.

## Open questions
None.

## Next steps, in order
1. **P1 · build the picked option**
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
