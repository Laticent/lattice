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
line: fix-added-note-recorded
state: working
updated: 2026-12-25T23:41:06Z
budget: 1 agent run (Opus checker)
goal: add-slide-gallery:8 stops racing the 1.8 s New slide note (nightly 51780046921)
waits_on: none
unblocks: none
---

## Where it stands
Fix committed (a18cab74b): expectAddedNote records the door's note from before the click. Local #34 evidence in the PR body; CI dispatches of the nightly on the branch running; one checker reviewing.

## Open questions
None.

## Next steps, in order
1. **P1 · Checker findings, then the card**
   - why: HARD RULE #28
   - where: PR #4545
   - done when: checker graded, card posted, desk told `card ready #4545 <sha>`
   - evidence: the nightly dispatches on fix/added-note-recorded green
   - verify: `npm run queue:precheck`, then `npm run card`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
