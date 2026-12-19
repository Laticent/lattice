---
title: 🧪 flake fix
owner: James Tiberius Kirk · session_015KSkL4fqffYZxtGJEqGptV
branch: claude/flake-phone-sheet-tap
pr: 4393
role: worker
desk: none
tags: []
line: flake-phone-sheet-tap
state: handed off
reason: usage
checkpoint: 90% (kirk)
updated: 2026-12-19T13:58:46Z
budget: "1 agent run (Opus), one checker: code review done, grade pending"
goal: a phone sheet snaps on focus changes again, so phone-sheet-tap-after-typing:61 is green
waits_on: none
unblocks: none
---

## Where it stands
#4393 (draft, head 51ed985) restores `transition` on `sheetBox`. #4363 had dropped it, so `duration-500` animated `all` and phone sheets slid their resize. The fix is green: main with a fresh `build:e2e` fails the negative control on mobile and webkit-phone, the fix passes 8/8, and the repeat run passed 120/120. The checker found no defects in its code review; its two notes are done (changeset wording, `followups.d/4393-p1` for the motion gate gap). Stopped at the 95% usage line on 12-19 with the load run and the full mobile + webkit-phone suites still running (`ps-load2.log`, `ps-full.log` in the session scratchpad, which may be gone after the reset: re-run them). Not yet done: fill RESULTS_PLACEHOLDER and CHECKER_PLACEHOLDER in the PR body, mark the PR ready and add `ci:run`, get the checker's grade, post the 🚦 card, send `card ready`.

## Open questions
None.

## Next steps, in order
1. **P1 · Card #4393**
   - why: unblocks the phone nightly
   - where: PR #4393
   - done when: 🚦 card posted, card ready sent
   - evidence: ps-full.log, ps-load2.log
   - verify: CI green; queue:precheck

## Gotchas met
- `E2E_PREBUILT=1` serves whatever `docs/dist` holds: rebuild with `cd docs && npm run build:e2e` after `main` moves, or the run tests old product code.
- A checker agent can `git checkout` the PR's remote branch and leave HEAD detached: check `git branch --show-current` before committing.

## Do not
- Push to a branch another session holds (HARD RULE #31).
