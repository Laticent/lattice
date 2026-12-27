---
title: ⚡ Perf 10 · opening anything never freezes
owner: John Luke Picard · session_01DPMMjFFe5itXRo2VagPzfm
branch: fix/studio-open-freezes
pr: 4605
role: worker
desk: none
tags:
  - pr:4605
line: studio-opens
state: working
checkpoint: 25% (picard)
updated: 2026-12-27T23:08:21Z
budget: 1 agent run (one checker, reused)
goal: No Studio open blocks the page over 100 ms (4x CPU)
waits_on: "after 1.0.0; #4609 fix, #4612, #4597"
unblocks: none
---

## Where it stands
Paused by the desk until after 1.0.0. The code is written, reviewed and timed, and the browser suites have run on it; the
numbers and the misses are in the PR body. The causes and the fixes are in
`engineering/decisions/2026-12-27-studio-open-freezes.md`. Full CI has not run: the PR is a draft.

## Open questions
None.

## Next steps, in order
1. **P1 · Rebase after the #4609 fix, #4612 and #4597**
   - why: `fix/studio-edit-memory` conflicts in `StudioShell.tsx`; the other two shorten three first opens
   - where: the fix functions (`refine` to `applyAll`)
   - done when: theirs stay plain functions, with our edits inside
   - evidence: `open-gate.test.tsx` and their memory test are green
   - verify: `cd docs && npx vitest run src/components/studio`
2. **P1 · Time it again, `main` against the rebased branch**
   - why: today's numbers predate those three changes
   - where: `docs/scripts/open-bench.mjs`
   - done when: every table in the PR body has 3 alternated rounds, 10 where the gain is small or the ranges overlap
   - evidence: the tables in the PR body
   - verify: build both, serve each, then `ARMS=base=<url>,new=<url> ROUNDS=3 node scripts/open-bench.mjs`
3. **P1 · Full CI, then the same checker's grade and the card**
   - why: the first grade was MEDIUM; its points are closed but not graded again
   - where: PR #4605, marked ready only on the desk's word
   - done when: CI is green and the card is posted
   - evidence: the card
   - verify: `npm run queue:precheck`
4. **P2 · iPhone Simulator run**
   - why: the keyboard is only simulated here
   - where: Share, Feedback and Chat, upright and sideways, keyboard up and closed
   - done when: each stands on the keyboard and drops back
   - evidence: the run's link on the card
   - verify: `platform-suites.yml`

## Gotchas met
- A headless browser can get the `lite` device tier: the bench now asks for one and prints it.
- Never time while a build, a push hook or a test runs on the same machine.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Edit `lib/core/slide-camera.mjs` (Perf 8) or the sheet code in `lib/engine` (Perf 1).
- Merge or mark ready before 1.0.0 is out and the owner says so.
