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
updated: 2026-12-28T00:47:38Z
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
1. **P1 · Rebase after three other changes land**
   - why: all three meet this work
   - where: `StudioShell.tsx`, `refine` to `applyAll`
   - done when: theirs stay plain functions, our edits inside
   - evidence: `open-gate.test.tsx` is green
   - verify: `cd docs && npx vitest run src/components/studio`
2. **P1 · Time it again, `main` against the branch**
   - why: today's numbers predate those changes
   - where: `docs/scripts/open-bench.mjs`
   - done when: 3 alternated rounds a table
   - evidence: the tables in the PR body
   - verify: run it with `ARMS=` on two builds
3. **P1 · Full CI, the checker's grade, the card**
   - why: the first grade was MEDIUM
   - where: PR #4605, ready on the desk's word
   - done when: CI is green, the card is posted
   - evidence: the card
   - verify: `npm run queue:precheck`
4. **P2 · iPhone Simulator run**
   - why: the keyboard is only simulated here
   - where: Share, Feedback and Chat
   - done when: each stands on the keyboard
   - evidence: the run's link on the card
   - verify: `platform-suites.yml`

## Gotchas met
- The three changes to rebase on: the fix for #4609 (`fix/studio-edit-memory`, conflicts), #4612 and #4597.
- Use 10 rounds where a gain is small or the ranges overlap; 3 gave a false 23% loss on the map once.
- Time the phone keyboard upright and sideways, up and closed again.
- A headless browser can get the `lite` device tier: the bench now asks for one and prints it.
- Never time while a build, a push hook or a test runs on the same machine.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Edit `lib/core/slide-camera.mjs` (Perf 8) or the sheet code in `lib/engine` (Perf 1).
- Merge or mark ready before 1.0.0 is out and the owner says so.
