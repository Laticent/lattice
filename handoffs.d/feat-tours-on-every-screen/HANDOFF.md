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
updated: 2027-01-02T01:15:11Z
budget: 0 agent runs (Opus)
goal: Studio tours work on every screen
waits_on: "#4907"
unblocks: 1.0.0 (#3449)
---

## Where it stands
All six Studio tours have a phone and a tablet version, and one test runs every tour on phone, tablet and desktop, both ways up. Everything is pushed.
With #4907 at `7b538fb` merged in, 185 of 188 browser tests passed. The three failures, all in WebKit, came from pointing at a panel before it had slid in and closing a late one too soon; `450271f` fixes both. The step test also undercounted time on a busy machine; that is corrected, and it still fails when panels close after a second or the cursor stays on a title. WebKit repeats on a busy machine are going. Still owed after #4907's last push: one full run and the WebKit practice of the iPhone and iPad script.
Unverified: the iPhone and iPad Simulator, and real devices.

## Open questions
None.

## Next steps, in order
1. **P1 · Merge main in once #4907 has landed**
   - why: its caption bar replaces the one here.
   - where: `docs/src/components/studio/`, files under Gotchas
   - done when: main is merged in and no caption mover is left here.
   - evidence: the tour step test, green in three browsers.
   - verify: `npx playwright test tour-steps` on all five projects
2. **P1 · Simulator run and pictures**
   - why: only there are real touches proven.
   - where: a script in a comment on #4911.
   - done when: the verdict is GOOD and the page is made.
   - evidence: the run link and the page.
   - verify: every row prints pass
3. **P1 · Record the changed lines, then the card**
   - why: a changed line has no recorded voice yet.
   - where: `tools/record-lesson-voice.mjs`, after #4909.
   - done when: `--check` is clean and the card is posted.
   - evidence: the check's output, count and cost sent to the Tours desk.
   - verify: `npm run queue:precheck`

## Gotchas met
- Merging #4907: drop `clearCaption` in `studio-actions.ts`, `use-studio-demo.ts`, `tours/present.ts` and `tours/tour-kit.ts`; keep only the lesson half of `docs/e2e/tour-clear.spec.ts`; fix the stale words in `docs/route-budget.d/4904-go-further.md`.
- The Simulator script is started by the command center: post it, then send `ready 4911 <comment id>`. The owner sees the pictures before a card.
- A panel's title has a place on screen before its panel has slid in. Wait for the slide to end before pointing at it.
- On a phone the "Show me" row's text starts with "6 guided tours".

## Do not
- Record voice before #4909 has merged.
- Push to a branch another session holds (HARD RULE #31).
