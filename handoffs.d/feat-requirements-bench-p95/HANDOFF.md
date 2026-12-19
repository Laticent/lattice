---
title: "Requirements page: bench numbers with machine, condition and p95 (after #4351)"
owner: James Tiberius Kirk · session_015KSkL7nSNqs8UE2KSVQ95A
branch: feat/requirements-bench-p95
pr: none yet
role: worker
desk: none
tags:
  - area:docs
line: requirements-bench-p95
state: working
updated: 2026-12-19T03:13:10Z
budget: 0 agent runs (Opus)
goal: public bench numbers state machine, condition, p95
waits_on: none
unblocks: none
---

## Where it stands
New line of work from the command center (2026-12-19), after the owner's rule (event d3f0207f): "numbers are only
useful if we spell out the machine they ran on and the condition it was in and the p95 numbers is what we would
want". Branch cut from main at c441a7a1; no code yet. The proof plan goes in the PR body first.

Design so far: the bench keeps `machineFingerprint()` as is (it gates comparisons) and writes two descriptive
blocks at bless, `machine` and `condition`, plus a p95 per render dataset (tinybench 6 has no p95; keep samples
with `retainSamples`). The page's NFR-PERF-003 reads them through the generator's existing `{{file#dot.key}}`.

## Open questions
- NFR-PERF-002 is a budget (median ceilings), not a measurement. Asked the command center: machine and
  condition only (recommended), or p95 ceilings too (the owner's numbers, a separate PR)?

## Next steps, in order
1. **P1 · Proof plan in a draft PR, reviewed by a checker**
   - why: the plan sets the bar before the build
   - where: PR body `## Proof plan`
   - done when: the plan has the checker line
   - evidence: the PR body
   - verify: `npm run card -- --check` reads it
2. **P2 · Bench, baseline, page; bless on a quiet machine; before/after screenshots**

## Gotchas met
- Pre-commit `affected-tests` on bench files runs ~700–950 s; don't commit mid-bench.
- A bless changes `baseline.json`, which the requirements page cites: run `npm run build`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Put load or other per-run conditions into `machineFingerprint()`: it decides whether two runs compare.
