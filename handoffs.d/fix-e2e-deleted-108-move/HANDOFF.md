---
title: "🧪 Flake fix: studio-deleted :334/:315 (reload in Undo window)"
owner: John Luke Picard · session_01DPMMjHe2J1cxVM6BcNYoEb
branch: fix/e2e-deleted-108-move
pr: 4511
role: worker
desk: none
tags:
  - flaky-test
  - claim:test:studio-deleted:108
line: fix-e2e-deleted-108-move
state: working
updated: 2026-12-23T18:21:01Z
budget: 0 agent runs (Opus)
goal: a stalled vault move at studio-deleted :108 reports what the page held, so the next red names the cause
waits_on: none
unblocks: none
---

## Where it stands
0ac2ceab adds `untilNewDeckInVault` (30 s poll, `stalled-move.json` on failure) to `docs/e2e/studio-deleted.spec.ts`. Draft PR #4511 is open. Failing case shown locally (the forced stall fails at 30 s, with the dump attached). The whole spec passed 192/192 alone; under load it passed 94/96, and both failures are the two-tab test's timeout that #4508 fixes.

## Open questions
None.

## Next steps, in order
1. **P1 · Grade #4511 and post its card**
   - why: the flake desk asked for this dump-on-stall PR, test-only
   - where: PR #4511, branch fix/e2e-deleted-108-move
   - done when: CI green (label ci:run), a checker grades it, the 🚦 card is posted, and the command center gets `card ready`
   - evidence: the PR body's Tests table
   - verify: `gh api repos/laticent/lattice/pulls/4511`
2. **P2 · After #4508 merges: 📋 standup on #4508, then self-check**
   - why: post-merge routine
   - where: PR #4508 (in the merge queue)
   - done when: standup posted
   - evidence: the comment
   - verify: the PR's comments

## Gotchas met
- The pre-push hooks fail in a worktree without node_modules; push from the main checkout.
- In the nightly dispatch, send the inputs as JSON through `--input -`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
