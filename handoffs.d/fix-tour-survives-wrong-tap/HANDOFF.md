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
updated: 2027-01-02T09:33:35Z
budget: 0 agent runs (Opus)
goal: A tour or lesson ends only when it finishes, on Escape, on Stop, or on Back on a phone. A wrong tap never ends it and never changes a deck.
waits_on: none
unblocks: 1.0.0 (#3449)
---

## Where it stands
The bar is built side by side, as the owner picked (command center event e7cbacc1-357b-8a21-b2af-7ab678dc2eaa). A tour hidden behind another
tab or app goes on by itself on return (event c046487f-6cd7-8287-a631-3fe821998515). A recording that does not load is said, and Play tries again.
A press on Stop counts even if the phone leaves out its click: the Simulator's log of the sound run showed one that was lost.

The owner's answer behind the PR: "pause the tour when someone taps" (command center event 4cb68048-9539-82e7-a986-0d773a0a7de5).

## Open questions
- None for the owner. Settled: the exported Guide may grow (event c47317f9-016f-8c59-8fcf-a046da2f7146, asked at 5.4 KB; the bar is out of the export since, which is now 5.3 KB smaller than on main, say so on the card).

## Next steps, in order
1. **P1 · Touch script and short sound script on the final head**
   - why: real touches are only proven in the Simulator.
   - where: scripts in comments on the PR, then their ids to the command center.
   - done when: no row fails and none is NOT TESTED.
   - evidence: the run link.
   - verify: each row shows that the tap arrived and what the page did.
2. **P1 · Checker, then the card**
   - why: the merge ask needs both.
   - where: `engineering/workflow/pre-merge-card.md`.
   - done when: `npm run queue:precheck` passes and the card is on the PR.
   - evidence: the card.
   - verify: it is graded on the current head.
3. **P1 · Small PR after the merge: the "Loading the voice…" cue**
   - why: a line waits for its late voice, and nothing on screen says so.
   - where: `NarrateOptions.onWait`, drawn by the bar.
   - done when: a late list or clip shows the cue while the line waits.
   - evidence: pictures, and a browser test.
   - verify: the test fails without the cue.
4. **P1 · Own PR after #4843: Present keeps talking behind another tab**
   - why: the owner asked for it before 1.0.0; the plan is with the command center.
   - where: `docs/src/components/studio/read-aloud.ts`.
   - done when: a deck goes on to its last slide with another tab in front.
   - evidence: sound recorded in real Chrome, Firefox and WebKit.
   - verify: the same test stops after one slide on `main`.

## Gotchas met
- Types for the library resolve to `docs/src/lib/vetrina/dist`: run `npm run vetrina-lib:build` before `tsc`.
- Before the first press on a page a browser's audio context stays suspended and a clip never ends; the narrator now times out on it.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Change `docs/src/lib/suono` without the command center's word: the tone between clips is what makes car playback clean.
