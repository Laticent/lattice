---
title: "〰️ Fix: scroll-to-end lands on the top of the last slide (Source + Compose)"
owner: James Tiberius Kirk · session_015KSkL4onfQytKjN5pNEZM2
branch: fix/quickscroll-end-last-slide
pr: 4301
role: worker
desk: none
tags:
  - area:studio
  - claim:followup:3677-p1-quickscroll-does-not-end-editor-framing
  - claim:quick-scroll-editor-end
  - desk:jank
  - origin:desk-jank
line: quickscroll-end
state: working
updated: 2026-12-18T06:55:59Z
budget: 0 agent runs (Opus)
goal: Jump to bottom lands on the last slide top, Source and Compose
waits_on: none
unblocks: none
---

## Where it stands
PR #4301 open, CI green on 9e5ec6c. Card grader (checker): HIGH, limited by the rail-pick claim resting on a
synthesized visualViewport resize (ceiling: device iPad) and by no code review. Raise round 1: a checker code review
found 6 items. All fixed in 22f4c17: a tall last slide (two-stage end), "long" by content, Compose room observers
written in rAF, the flight's own element, and the rail test's 3 s timer held open. Failing arms are red for the tall
and rail tests. The reorder arm stayed green on both, so that test was dropped. Repeat and load runs on the new head
are in progress. The quality gate flagged a test clone; one `pressDown` helper fixed it (No regression vs baseline). Pre-existing reds filo-live:309 and compose-video-panel:17 are red on main and claimed by the flake desk.

## Open questions
None.

## Next steps, in order
1. **P1 · drive #4301 green and post the card**
   - why: CLAUDE.md default operating mode
   - where: PR #4301
   - done when: the 🚦 card is on the PR
   - evidence: the card
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
