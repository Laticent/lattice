---
title: ⚡ CI speed · studio-smoke back under ~14 min (no cap change)
owner: John Luke Picard · session_01DPMMjFGgbYLNewduHVbkhC
branch: ci/unit-build-check-job
pr: 4518
role: worker
desk: none
tags: []
line: unit-check-job
state: working
updated: 2026-12-23T20:13:55Z
budget: 0 agent runs (Opus)
goal: build:check:all in its own job beside the unit legs
waits_on: none
unblocks: none
---

## Where it stands
Owner picked "Check gets own job" (CC event 8fd3f049, verified at source). 88a8fff: new job unit-build-check, gate
wiring, gate test (fails on main, 38/38 on branch). 8b9a81b: stale comment in build-css.test.js. Draft #4518.

## Open questions
None.

## Next steps, in order
1. **P1 · CI run on #4518**
   - why: claim 2 needs the live job list
   - where: PR #4518, ci:run
   - done when: new job green, no leg runs the check
   - evidence: run jobs and step names
   - verify: gh api runs/<id>/jobs

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
