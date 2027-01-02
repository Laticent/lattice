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
updated: 2027-01-02T04:25:30Z
budget: 0 agent runs (Opus)
goal: A tour or lesson ends only when it finishes, on Escape, on Stop, or on Back on a phone. A wrong tap never ends it and never changes a deck.
waits_on: none
unblocks: 1.0.0 (#3449)
---

## Where it stands
Built, reviewed three times, rebased on `main` with the new voice (#4909). Since the owner's iPhone try: the buttons have the house look,
Continue keeps the keyboard, and `docs/e2e/tour-voice.spec.ts` covers the silent second tour. Speed is the same as `main`.

The owner's answer behind it: "pause the tour when someone taps" (command center event 4cb68048-9539-82e7-a986-0d773a0a7de5).

## Open questions
- The owner on the button pictures: https://claude.ai/artifact/TKzGbBdhLfdbLR5FoKYWfX
- The owner on the exported Guide's 5.4 KB: https://claude.ai/artifact/2k7s5FxRmCfuMsoVzUDDY4

## Next steps, in order
1. **P1 · Short sound script for the iPhone Simulator**
   - why: the owner's second tour was silent on a real iPhone; only the list failure is measured so far.
   - where: a script in a comment on the PR, then its id to the command center. The tried build stays at a5de0f7b.feybon-docs.pages.dev.
   - done when: each row says heard or SILENT on the tried build and on this one.
   - evidence: the run link.
   - verify: the list-failure row is SILENT on the tried build.
2. **P1 · Final touch script for iPhone and iPad**
   - why: real touches are only proven there.
   - where: as above, on the final head.
   - done when: no row fails and none is NOT TESTED.
   - evidence: the run link.
   - verify: each row shows that the tap arrived and what the page did.
3. **P1 · Small PR after the merge: the "Loading the voice…" cue**
   - why: a late voice shows nothing today, and captions run ahead of it.
   - where: `NarrateOptions.onWait`, drawn by the bar.
   - done when: a late list or clip shows the cue, and the line waits for its voice.
   - evidence: pictures, and a browser test.
   - verify: the test fails without the cue.

## Gotchas met
- Types for the library resolve to `docs/src/lib/vetrina/dist`: run `npm run vetrina-lib:build` before `tsc`.
- Before the first press on a page a browser's audio context stays suspended and a clip never ends; the narrator now times out on it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Change `docs/src/lib/suono` without the command center's word: the tone between clips is what makes car playback clean.
