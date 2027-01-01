---
title: 🎬 Tours · Studio tours on phones
owner: unsigned (FEYBON_ACTOR not set) · session_015KSkL3mZgnKmcZsmtCXsZP
branch: fix/go-further-on-phones
pr: 4904
role: worker
desk: none
tags: []
line: vetrina-tours
state: working
updated: 2027-01-01T17:58:07Z
budget: 0 agent runs (Opus)
goal: on a phone or tablet, Go further opens the next tour that works there
waits_on: none
unblocks: none
---

## Where it stands
Fix and tests are in and green in Chromium, Firefox and WebKit. The checker found no code defect; its finds on the plan and tests are fixed. The Simulator script is rehearsed, not yet posted: it names the final head.

## Open questions
None.

## Next steps, in order
1. **P1 · Card for #4904**
   - why: phone visitors hit this today
   - where: fix/go-further-on-phones
   - done when: checker's finds fixed, script posted on the PR, card posted
   - evidence: demo-course.spec.ts, Simulator run
   - verify: npm run queue:precheck
2. **P1 · Phone and tablet versions of Read and Craft, on a branch of their own**
   - why: the owner wants every tour right on every device
   - where: docs/src/components/studio/tours/, fault list in #4905 (F2, F4 to F6, F8, F9, F12 to F15, F19, F20)
   - done when: a test walks every tour on phone, tablet and desktop, both ways up, and each step's target is on screen and uncovered
   - evidence: that test failing on main
   - verify: run it in three browsers

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
