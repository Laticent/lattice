---
title: Guide addressing
owner: James Tiberius Kirk · session_015KSkL48Pp7YcUjxYVUn3dT
branch: docs/guide-addressing-design
pr: 4324
role: worker
desk: none
tags:
  - line:guide-addressing
  - plan:pr-4324
line: guide-addressing
state: handed off
reason: rotate
updated: 2026-12-18T20:56:24Z
budget: 8 agent runs (Opus) for the line, 0 spent
goal: The Guide names its marks by declaration, not inference.
waits_on: none
unblocks: none
---

## Where it stands
The owner approved the 🗺️ plan on #4324: 5 slices, 1 session, 4 PRs, 8 agents
(https://github.com/Laticent/lattice/pull/4324#issuecomment-7853043343). #4324 is a draft holding the
decision note `engineering/decisions/2026-12-18-guide-addressing.md`, the spike
`tools/spike-guide-addressing.mjs` and one image. It is PR 1 of the line: the slices below land on this
branch, one commit each, and the PR goes ready when S1, S2 and the dot fix are done.
#4303 (proportional marks) merged as 181b749; its brief is
https://github.com/Laticent/lattice/pull/4303#issuecomment-7851329237.

## Open questions
None. Both owner calls are answered on #4324.

## Next steps, in order
Write the proof plan before any code (owner, via the command center, event d59832d3).
1. **P1 · S1: the declared-unit contract**
   - why: the Guide guesses targets; no janky things
   - where: kpi, agenda, divider; present-guide.ts
   - done when: those three resolve by declaration
   - evidence: guide-proportion test and both Guide e2e specs
   - verify: tier 1 checker, shared kernel
2. **P2 · Measure the bullet dot where it is drawn**
   - why: marks sit 12 px right; ripple crosses text
   - where: present-guide.ts markerBox, outside branch
   - done when: owner sees a ring on the real dot
   - evidence: dark and light renders on a claude.ai page
   - verify: tier 1 checker, it changes exports
3. **P3 · S2: test the two ranking survivors**
   - why: two ranking rules have no failing test
   - where: followups.d/4303-p3-guide-ranking-*.md
   - done when: the mutation battery: 0 survived
   - evidence: the battery's summary line
   - verify: tier 0 gates, tests only

## Gotchas met
- A worktree whose `node_modules` is a symlink to another checkout fails the agent-kit build step; run a
  real `npm ci` in it.
- After rebasing onto a new `main`, run `npm run build` before committing, or the pre-commit tests fail
  on generated files from `main`'s own changes.
- The pre-commit hook runs the affected unit tests: 12 to 15 minutes here. Chain commits with `&&` on the
  commit itself, not on a subshell that ends in `echo`, or a failed commit lets the next one run.
- `numFailedTestSuites` in vitest's JSON counts failed describe blocks, not files that failed to load.
- Renders go on a claude.ai page, never a branch (`communication.md`).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge: the owner merges (#7).
