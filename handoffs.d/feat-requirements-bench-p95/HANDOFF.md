---
title: "Requirements page: bench numbers with machine, condition and p95 (after #4351)"
owner: James Tiberius Kirk · session_015KSkL7nSNqs8UE2KSVQ95A
branch: feat/requirements-bench-p95
pr: 4372
role: worker
desk: none
tags:
  - area:docs
line: requirements-bench-p95
state: working
updated: 2026-12-19T03:49:32Z
budget: 0 agent runs (Opus)
goal: public bench numbers state machine, condition, p95
waits_on: none
unblocks: none
---

## Where it stands
New line of work from the command center (2026-12-19), after the owner's rule (event d3f0207f): "numbers are only
useful if we spell out the machine they ran on and the condition it was in and the p95 numbers is what we would
want". Branch cut from main at c441a7a1; no code yet. The proof plan goes in the PR body first.

Done: draft PR #4372 with the proof plan (checker-reviewed, 10 rows). Commit c1cc16ed: a bless records
`publicRun` (p95/p50 from 40 samples per public deck, nearest-rank; machine and condition blocks) through
`test/benchmark/bench-record.mjs`, with unit tests (failing arm and load runs done). Owner (event b217e7ee):
NFR-PERF-002 stays a budget; its value adds the machine and condition. The YAML draft is saved at
/tmp/claude-0/s/632429167673/scratchpad/requirements.yml.draft until the bless lands.

## Open questions
None.

## Next steps, in order
1. **P1 · Bless on a quiet machine (its own commit), then the YAML, page and changeset**
   - why: the plan sets the bar before the build
   - where: `test/benchmark/baseline.json`, `engineering/requirements/requirements.yml`
   - done when: the page shows p95, machine and condition
   - evidence: before/after screenshots
   - verify: `npm run build:check`
2. **P2 · Bench, baseline, page; bless on a quiet machine; before/after screenshots**

## Gotchas met
- Pre-commit `affected-tests` on bench files runs ~700–950 s, and pre-push `build-check` ~60 s: neither may overlap a bless.
- An unstaged YAML that cites missing baseline keys fails the commit's requirements test.
- A bless changes `baseline.json`, which the requirements page cites: run `npm run build`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Put load or other per-run conditions into `machineFingerprint()`: it decides whether two runs compare.
