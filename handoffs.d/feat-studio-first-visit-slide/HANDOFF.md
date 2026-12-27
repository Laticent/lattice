---
title: ⚡ Perf 2 · instant first slide for new visitors
owner: John Luke Picard · session_01DPMMjFCDi1CX4DbtBRjmJR
branch: feat/studio-first-visit-slide
pr: 4601
role: worker
desk: none
tags: []
line: studio-first-slide
state: working
updated: 2026-12-27T17:43:39Z
budget: 2 agent runs (Opus)
goal: New visitors see the first slide at once
waits_on: 1.0.0 to ship
unblocks: none
---

## Where it stands
The change is complete and proven on the emulated phone, desktop and three engines (PR body). Two reviews are done and every point is fixed. One instant-shell test (docked panel) is flaky on main too and is routed to the flake desk. The newcomer bake stays (measured). On slow 4G the live slide comes about 0.3 s later, stated in the PR for the owner. Full CI does not run on a draft here.

## Open questions
None.

## Next steps, in order
1. **P1 · Fix what CI finds**
   - why: a draft still has to be green
   - where: this branch
   - done when: CI is green
   - evidence: the PR's checks
   - verify: `gh api repos/laticent/feybon/commits/<sha>/check-runs`
2. **P1 · After 1.0.0 ships, rebase on `main` and rerun the proof**
   - why: the owner holds every merge until 1.0 is out
   - where: docs/scripts/startup-bench.mjs
   - done when: the numbers in the PR body come from the rebased head
   - evidence: new tables in the PR body
   - verify: two builds side by side with `docs/scripts/serve-h2.mjs`

## Gotchas met
- `serve-h2.mjs` caches files in memory: restart it after a rebuild.
- Never copy `docs/dist` while a build is running.

## Do not
- Mark the PR ready, arm auto-merge or merge: the owner has not said so.
- Push to a branch another session holds (HARD RULE #31).
