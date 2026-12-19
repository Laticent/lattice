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
updated: 2026-12-19T08:04:35Z
budget: 0 agent runs (Opus)
goal: public bench numbers state machine, condition, p95
waits_on: none
unblocks: none
---

## Where it stands
Line of work from the command center (owner's rule, event d3f0207f; NFR-PERF-002 scope, event b217e7ee). Draft
PR #4372 carries the checker-reviewed proof plan. Commits: c1cc16ed (bless records `publicRun`: p95/p50 from 40
samples per public deck, nearest-rank, plus machine and condition blocks, via `test/benchmark/bench-record.mjs`,
with unit tests); 6acd7ddf (the public pass runs right after the render tier; run last it read ~36% slow);
0a00a07b (the re-bless: p95 132.93 ms / 58 slides, 379.21 ms / 348 slides; clears main's drift); then the YAML
and page (84248a36). The code review found 5 should-fixes (all taken: the regression sentence, the load claim, a
rounding-blind test, browser rows left under a new stamp, docs). Rebased onto main for #4351: this branch's bench
still had the stalling wait, so 0a00a07b's export rows include 60 s stalls; a full browser-tier re-bless replaces
them. Commits 462cc3fe (review fixes) and c780e994 (performance.md) are split by work kind: proof-plan.test.js
reads the working tree (owned by #4366's session, fix in flight). a671fd44: the full browser-tier re-bless (p95 142.9 /
447.2 ms; export rows stall-free). Sign-off page: https://claude.ai/artifact/DVdiKQEZF4vgPQj7KmsnEH (PR comment links it). Usage passed 75%: one raise round at most, no fan-out beyond the mandated checker.

## Open questions
None.

## Next steps, in order
1. **P1 · After screenshots, ready #4372, code review + grade (one checker), card with the owner's steps**
   - why: the plan sets the bar before the build
   - where: PR #4372; `.scratch/look-req/before-*` exist
   - done when: the card is on the PR with the owner's page sign-off step
   - evidence: before/after page at 1440, 820, 390
   - verify: `npm run card` accepts it
2. **P2 · Tell the command center `card ready`**

## Gotchas met
- Pre-commit `affected-tests` on bench files runs ~700–950 s, and pre-push `build-check` ~60 s: neither may overlap a bless.
- Hooks test the WORKING TREE: an unstaged YAML or baseline that the page cites fails the commit's requirements test.
- Time the public pass early: after the other tiers it reads ~36% slow.
- Bless with every browser tier (`--export --print --sweep --cli --callouts --camera`), on a bench that has #4351.
- A bless changes `baseline.json`, which the requirements page cites: run `npm run build`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Put load or other per-run conditions into `machineFingerprint()`: it decides whether two runs compare.
