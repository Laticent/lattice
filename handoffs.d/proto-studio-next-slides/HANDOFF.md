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
updated: 2026-12-27T18:46:59Z
budget: 2 agent runs (Opus)
goal: New visitors see the first slide at once
waits_on: 1.0.0 to ship
unblocks: none
---

## Where it stands
Parked prototype branch, no PR: slides 2 to 6 for an early tap on Next. Read docs/scripts/proto/README.md. It starts from feat/studio-first-visit-slide (#4601), which holds the shipped work and its own current handoff.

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
