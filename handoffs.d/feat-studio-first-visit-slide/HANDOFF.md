---
title: ⚡ Perf 2 · instant first slide for new visitors
owner: John Luke Picard · session_01DPMMjFCDi1CX4DbtBRjmJR
branch: feat/studio-first-visit-slide
pr: 4601
role: worker
desk: none
tags: []
line: feat-studio-first-visit-slide
state: working
updated: 2026-12-27T16:49:29Z
budget: 2 agent runs (Opus)
goal: A first-time Studio visitor sees the real first slide before the app loads, and nothing moves
waits_on: 1.0.0 to ship
unblocks: none
---

## Where it stands
The change is complete and proven on the emulated phone, desktop and three engines (PR body). Draft PR open; the code review by checker ab52cedb865e6224b is running.

## Open questions
None.

## Next steps, in order
1. **P1 · Fix what the code review and CI find**
   - why: a draft still has to be green
   - where: this branch
   - done when: the review has no open finding and CI is green
   - evidence: the PR's checks and the review reply
   - verify: `gh api repos/laticent/feybon/commits/<sha>/check-runs`
2. **P1 · After 1.0.0 ships, rebase on `main` and rerun the proof**
   - why: the owner holds every merge until 1.0 is out
   - where: `docs/scripts/startup-bench.mjs` and `docs/e2e/studio-saved-slide.spec.ts`
   - done when: the numbers in the PR body come from the rebased head
   - evidence: new tables in the PR body
   - verify: two builds side by side with `docs/scripts/serve-h2.mjs`

## Gotchas met
- `serve-h2.mjs` caches files in memory: restart it after a rebuild.
- Never copy `docs/dist` while a build is running.

## Do not
- Mark the PR ready, arm auto-merge or merge: the owner has not said so.
- Push to a branch another session holds (HARD RULE #31).
