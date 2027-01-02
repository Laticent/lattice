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
updated: 2027-01-02T06:57:58Z
budget: 0 agent runs (Opus)
goal: Studio tours work on every screen
waits_on: "#4907"
unblocks: 1.0.0 (#3449)
---

## Where it stands
All six Studio tours have a phone and a tablet version, and one test runs every tour on phone, tablet and desktop, both ways up. Everything is pushed.
The Playground tour has a step test too: 6 of 6 with #4907 merged in, and it fails when the palette line points at the hidden control. The Welcome line is changed (owner, event b0ffd309) and its four pictures retaken. The getting-started callouts frame their targets; the label's own width is an engine fault, for its own PR once the owner picks an option. The Present link row is gone from Share, with its tour line, slide and pictures (owner, event e718ced9). With #4907 at `bcc36ef` merged in, Welcome, Craft and Share passed 18 of 18 in WebKit on a busy machine, and the WebKit practice of the iPhone and iPad script passed 14 of 14. Main is merged in with the new voice (#4909). This branch's own caption mover is gone, so until #4907 lands the caption covers what sits at the bottom of a phone.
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
3. **P1 · The card**
   - why: every line is recorded; the owner approved the words.
   - where: #4911, once #4907 is in.
   - done when: the card is posted.
   - evidence: the recorder's `--check` is clean.
   - verify: `npm run queue:precheck`

## Gotchas met
- Merging #4907: keep only the lesson half of `docs/e2e/tour-clear.spec.ts`, fix the stale words in `docs/route-budget.d/4904-go-further.md`, and declare this PR's page size.
- The Simulator script is started by the command center: post it, then send `ready 4911 <comment id>`. The owner sees the pictures before a card.
- A panel's title has a place on screen before its panel has slid in. Wait for the slide to end before pointing at it.
- On a phone the "Show me" row's text starts with "6 guided tours".

## Do not
- Record voice here: the Tours desk does all the recording.
- Push to a branch another session holds (HARD RULE #31).
