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
updated: 2026-12-23T11:41:37Z
budget: 0 agent runs (Opus)
goal: studio-smoke's normal run under ~14 min with the 20-minute cap unchanged and no test weakened
waits_on: owner's pick on the ❓ card (#4497), default two runners at 15:40 UTC
unblocks: none
---

## Where it stands
Measured (decision note `engineering/decisions/2026-12-23-studio-smoke-time.md`): tests are 73% of a 14.3-min median; one 4-core runner is CPU-saturated at 2 workers; `--shard=K/2` ran 6.0 + 5.7 min locally, 219/219 passed. ❓ card posted on #4497; `ask #4497` sent to the command center.

## Open questions
None.

## Next steps, in order
1. **P1 · build the picked option (default: 2-way matrix shard of studio-smoke)**
   - why: a slow runner hit the 20-minute cap on #4494 with no test failed
   - where: `.github/workflows/ci.yml` job `studio-smoke`; ci.yml header timing table; the decision note
   - done when: both legs green on #4497 and each leg's total is ~14 min or less
   - evidence: per-leg step times from #4497's CI runs; the union of the legs' test lists is the 219 @smoke tests
   - verify: `gh api repos/laticent/lattice/actions/runs/<id>/jobs` step times; `--shard=K/2 --list` locally

## Gotchas met
- `E2E_SHARD` (the nightly's time-balanced legs) uses full-suite weights and splits the @smoke subset 81/138; plain `--shard` splits it 110/109 by count, balanced in time (622/589 test-seconds).
- A decision note needs `status:` + `summary:` front matter, or the pre-push build-check fails.

## Do not
- Push to a branch another session holds (HARD RULE #31).
