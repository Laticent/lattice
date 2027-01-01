---
title: 🎬 Tours · A wrong tap never ends it
owner: unsigned (FEYBON_ACTOR not set) · session_015KSkL3hTsUmLg1QojuBLkc
branch: fix/tour-survives-wrong-tap
pr: 4907
role: worker
desk: none
tags: []
line: fix-tour-survives-wrong-tap
state: working
updated: 2027-01-01T23:25:09Z
budget: 0 agent runs (Opus)
goal: A tour or lesson ends only when it finishes, on Escape, on Stop, or on Back on a phone. A wrong tap never ends it and never changes a deck.
waits_on: none
unblocks: 1.0.0 (#3449)
---

## Where it stands
The library (`docs/src/lib/vetrina`: guard, clock, pause, hint), the Studio tours and lessons, the Playground's Back, docs and the changeset are
written. Unit tests pass; the new browser spec `docs/e2e/tour-stray.spec.ts` passes in Chromium, WebKit and Firefox.

The owner's answer behind it: "pause the tour when someone taps" (command center event 4cb68048-9539-82e7-a986-0d773a0a7de5).

## Open questions
None.

## Next steps, in order
1. **P1 · Mac Simulator run**
   - why: real touches, sound and turning the device are only proven there.
   - where: a script in a comment on the PR, then `ready <PR> <comment id>` to the command center.
   - done when: its verdict line says GOOD on an iPhone and an iPad.
   - evidence: the run link.
   - verify: every row prints pass.
2. **P1 · Playground turned sideways**
   - why: #4878 ends the tour on a turn; the agreed behavior is to hold it and go on when upright.
   - where: `docs/src/components/playground/playground-tour.js`, once #4878 is on `main`.
   - done when: a turn and back leaves the tour running.
   - evidence: a browser test in `tour-stray.spec.ts`.
   - verify: it fails with the hold taken out.

## Gotchas met
- Types for the library resolve to `docs/src/lib/vetrina/dist`: run `npm run vetrina-lib:build` before `tsc`.
- Before the first press on a page a browser's audio context stays suspended and a clip never ends; the narrator now times out on it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
