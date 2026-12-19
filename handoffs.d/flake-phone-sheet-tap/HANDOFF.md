---
title: 🧪 flake fix session
owner: James Tiberius Kirk · session_015KSkL4fqffYZxtGJEqGptV
branch: claude/flake-phone-sheet-tap
pr: 4393
role: worker
desk: none
tags: []
line: flake-phone-sheet-tap
state: working
checkpoint: 90% (kirk)
updated: 2026-12-19T13:36:57Z
budget: "1 agent run (Opus), one checker: code review done, grade pending"
goal: a phone sheet snaps on focus changes again, so phone-sheet-tap-after-typing:61 is green
waits_on: none
unblocks: none
---

## Where it stands
#4393 (draft) restores `transition` on `sheetBox` (#4363 dropped it, so a bare `duration-500` animated `all`). Main with a fresh `build:e2e` fails the negative control on mobile and webkit-phone; the fix passes 8/8. A changeset and `followups.d/4393-p1` (the motion gate gap) are committed. The checker found no defects in its code review. Running now, logged in the session scratchpad: repeat (`ps-repeat.log`), load (`ps-load2.log`), and the full mobile + webkit-phone suites (`ps-full.log`).

## Open questions
None.

## Next steps, in order
1. **P1 · Finish #4393's evidence and card**
   - why: the Flake Desk's brief #4; it unblocks the mobile and webkit-phone nightly
   - where: branch claude/flake-phone-sheet-tap, PR #4393
   - done when: repeat, load and the full phone suites are read, the PR body's RESULTS_PLACEHOLDER and CHECKER_PLACEHOLDER are filled, the PR is marked ready with `ci:run`, CI is green, the checker grades, and the 🚦 card is posted with `card ready` sent
   - evidence: ps-repeat.log, ps-load2.log, ps-full.log; a failure in the full run must be checked against main on a fresh build before it is called this PR's
   - verify: `gh api repos/laticent/lattice/commits/<head>/check-runs`; `npm run queue:precheck`

## Gotchas met
- `E2E_PREBUILT=1` serves whatever `docs/dist` holds: rebuild with `cd docs && npm run build:e2e` after `main` moves, or the run tests old product code.
- A checker agent can `git checkout` the PR's remote branch and leave HEAD detached: check `git branch --show-current` before committing.

## Do not
- Push to a branch another session holds (HARD RULE #31).
