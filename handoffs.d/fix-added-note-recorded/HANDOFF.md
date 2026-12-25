---
title: 🧪 Nightly 12-25 reds on main
owner: John Luke Picard · session_01DPMMjFcE6LGbpFhgkPqTmk
branch: fix/added-note-recorded
pr: 4545
role: worker
desk: none
tags:
  - flaky-test
  - origin:desk-flaky
  - claim:test:add-slide-gallery-8
line: added-note
state: working
updated: 2026-12-25T23:49:38Z
budget: 1 agent run (Opus checker)
goal: add-slide-gallery:8 stops racing the door note
waits_on: none
unblocks: none
---

## Where it stands
Fix committed (a18cab74b), checker round 1 applied (3603fb3: skip an earlier note, read on each poll). Local #34 evidence in the PR body; nightly dispatches on the branch running.

## Open questions
None.

## Next steps, in order
1. **P1 · Checker findings, then the card**
   - why: HARD RULE #28
   - where: PR #4545
   - done when: card posted, desk told
   - evidence: the nightly dispatches on fix/added-note-recorded green
   - verify: `npm run queue:precheck`, then `npm run card`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
