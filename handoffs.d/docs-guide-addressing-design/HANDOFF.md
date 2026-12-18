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
updated: 2026-12-18T20:53:31Z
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
1. **P1 · S1: the declared-unit contract**
   - why: the Guide guesses its target; the owner asked for no janky things
   - where: `data-guide-unit` / `data-guide-part` on kpi, agenda and divider (the three the owner flagged),
     the manifest field, a conformance check; `docs/src/components/studio/present-guide.ts` reads them first
   - done when: those three components declare their units and the Guide resolves through them, with
     inference only as the fallback
   - evidence: `test/integration/export/guide-proportion.test.js` and both Guide e2e specs green; the kpi
     ring still holds its stat block (owner, 2026-12-18)
   - verify: tier 1 checker, because it edits the shared kernel
2. **P2 · The bullet dot is measured where the theme draws it (owner: "Ripple; fix dot in PR 1")**
   - why: `markerBox` puts an outside bullet flush against its text; the theme draws it about 12 px left,
     so the ripple crosses "Ch" (renders: https://claude.ai/artifact/8h1gVSKRKBtPGfps4gwh7k)
   - where: `present-guide.ts` `markerBox` (the `outside` branch); the repro deck is in
     `followups.d/4303-p3-guide-ink-room-edges.md` item 4
   - done when: the mark is centered on the real dot at 1440 and 390, and a ring around the real dot is
     shown to the owner as dark and light renders on a claude.ai page
   - evidence: the renders page; a unit test with the theme's marker offset
   - verify: tier 1 checker, because it changes exported output
3. **P3 · S2: tests for the two ranking mutant survivors**
   - why: two ranking rules have no failing test
   - where: `followups.d/4303-p3-guide-ranking-mutant-survivors.md`; delete it when done
   - done when: `node tools/mutate-guide-gestures.mjs` reports 0 survived
   - evidence: the battery's summary line
   - verify: tier 0 gates, because tests only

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
