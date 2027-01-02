---
title: 🎬 Tours · Studio tours on phones
owner: unsigned (FEYBON_ACTOR not set) · session_015KSkL3mZgnKmcZsmtCXsZP
branch: feat/tours-on-every-screen
pr: 4911
role: worker
desk: none
tags: []
line: vetrina-tours
state: working
updated: 2027-01-02T00:08:40Z
budget: 0 agent runs (Opus)
goal: A visitor on any device can press Go further from Welcome to the last tour, and each step shows the thing it talks about.
waits_on: "#4907"
unblocks: 1.0.0 (#3449)
---

## Where it stands
All six Studio tours have a phone and a tablet version, and one test runs every tour on phone, tablet and desktop, both ways up. Everything is pushed.
With #4907 at `9ce8877` merged in, every tour passed in Chromium, WebKit and Firefox; later fixes to panel titles passed their own runs. A full run against #4907's newest head, and a WebKit practice of the iPhone and iPad script, are going.
Unverified: the iPhone and iPad Simulator, and real devices.

## Open questions
None.

## Next steps, in order
1. **P1 · Merge main in once #4907 has landed**
   - why: both change the caption bar; #4907's own version replaces the one here.
   - where: `docs/src/components/studio/studio-actions.ts`, `use-studio-demo.ts`, `tours/present.ts`, `tours/tour-kit.ts` (drop `clearCaption`); `docs/e2e/tour-clear.spec.ts` (keep the lesson half only); `docs/route-budget.d/4904-go-further.md` (stale words).
   - done when: main is merged in and no caption mover is left here.
   - evidence: the tour step test, green in three browsers.
   - verify: `npx playwright test tour-steps` on all five projects
2. **P1 · Simulator run and pictures**
   - why: real touches are only proven there, and the owner sees the pictures before a card.
   - where: a script in a comment on #4911, then `ready 4911 <comment id>` to the command center.
   - done when: its verdict says GOOD on iPhone and iPad, and the light and dark page is made.
   - evidence: the run link and the page.
   - verify: every row prints pass
3. **P1 · Record the changed lines, then the card**
   - why: a changed line has no recorded voice yet.
   - where: `tools/record-lesson-voice.mjs`, after #4909 has merged and is in this branch.
   - done when: `--check` is clean and the card is posted.
   - evidence: the check's output, count and cost sent to the Tours desk.
   - verify: `npm run queue:precheck`

## Gotchas met
- A panel's title has a place on screen before its panel has slid in. Wait for the slide to end before pointing at it.
- On a phone the "Show me" row's text starts with "6 guided tours".

## Do not
- Record voice before #4909 has merged.
- Push to a branch another session holds (HARD RULE #31).
