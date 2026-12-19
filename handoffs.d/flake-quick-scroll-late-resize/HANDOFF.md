---
title: "Flake fix: Studio reader — settings-reopen:81 (mobile, load) + quick-scroll:345 (desktop)"
owner: James Tiberius Kirk · session_015KSkL6NvzHQwj2Hcn2ATnt
branch: claude/flake-quick-scroll-late-resize
pr: 4367
role: worker
desk: none
tags:
  - flaky-test
  - origin:desk-flaky
line: flaky-tests
state: working
checkpoint: 75% (kirk)
updated: 2026-12-19T05:11:47Z
budget: 2 agent runs (Opus)
goal: "#4367 merged with a VERY HIGH card on its head"
waits_on: none
unblocks: studio-smoke and the Studio nightly
---

## Where it stands
- #4367 (QuickScroll drops only when the box it was placed in changes) is complete: product fix `39242b20`, tests on `82050d8d8`, comment fix `ffdb0d144`.
- Local, on `82050d8d8`: the failing arm with main's `quick-scroll.tsx` is 6/6 red. Both late-callback tests ran 20/20 alone and 80/80 at 4 workers on desktop and webkit-phone.
- CI's runners, Studio e2e nightly dispatch 50443855066 on `82050d8d8`: 40/40 on desktop, mobile and webkit-phone. Main's code on the same runners (run 50437627427) failed 5 to 9 in 20.
- The old 🚦 card (comment 7859879388) is marked stale. The new card waits on the checker's grade.
- The sibling #4370 (overview reopen) merged at `5c2a3f157`.

## Open questions
None.

## Next steps, in order
1. **P1 · Grade and post the new 🚦 card for #4367**
   - why: the old card graded `9f2f54cf`, before the tests changed
   - where: PR #4367; card YAML from engineering/card-examples/pre-merge.yml
   - done when: a card graded by checker a681984638c227350 is on the PR at the current head, and the command center has `card ready`
   - evidence: the PR body's Tests table (local arm, repeat, load; CI runs)
   - verify: `npm run card` exits 0; `npm run queue:precheck` exits 0
2. **P2 · Remove this folder before the merge ask**
   - why: a handoff folder never reaches main
   - where: handoffs.d/flake-quick-scroll-late-resize
   - done when: `npm run handoff -- close` is committed and pushed, `ci:run` is added, and CI is green on that head
   - evidence: green `ci` on the close head
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- On this 4-core sandbox, the original `:351` failure never reproduces, even with CPU throttling. Use the Studio e2e nightly's filtered dispatch (`spec`, `repeat`, `workers`) to test on CI's runners. One dispatch costs about 100 runner-minutes and 15 minutes.
- A revealed control hides itself after `IDLE_MS` (1.5 s). Assert that it stays mounted, never that it is still shown.
- A drop's unmount commits later than two frames after the callback, so watch the control for 30 frames.
- A push to a ready PR runs no CI. Add the `ci:run` label once per completed plan item.

## Do not
- Push to a branch another session holds (HARD RULE #31).
