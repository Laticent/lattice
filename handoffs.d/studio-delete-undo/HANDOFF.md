---
title: Studio action semantics audit
owner: John Luke Picard · session_01DPMMjFJfA4cwKQDc34yfvu
branch: claude/studio-delete-undo
pr: 4210
role: worker
desk: none
tags: []
line: studio-delete-undo
state: working
updated: 2026-12-14T16:54:20Z
budget: 4 agent runs (Opus)
goal: fix 1, deletes act at once with Undo
waits_on: none
unblocks: fixes 2 to 4 of the plan
---

## Where it stands
Deck delete is done: it stages the deck, shows a toast with Undo, and purges the data after the window ends (or at the next boot). Five store tests, with a failing arm. Not yet driven in a browser.
Slide delete is done (c612832): Compose deletes in one tap and the toast names what went, with Undo; it still asks while others are live, as the strip does. The strip already had Undo on its note (owner's call, 2026-10-28), so it is unchanged. Driven in Chromium (`notices-render.spec.ts`, 8/8 at 4 workers); smoke 204/204.
Library deletes are done (5d36fa24): one tap, toast Undo, the record purged when the window ends or at the next boot (`library-staged-delete.ts`). Six Library specs updated and green on desktop; the deck-delete spec now drives delete, Undo and the purge in Chromium (4/4 at 4 workers). Checker graded HIGH; raise in d682d989 (staged lists cleared with the data, a second tab's boot spares a live Undo, six failing arms shown). Regrade VERY HIGH; its last LOW note (a reload inside the window left the item hidden) is fixed with a second boot pass and an e2e (4/4, red without the fix). Next: the card.

## Open questions
None. The owner chose all four fixes, in order (relayed by the command center, 2026-12-14).

## Next steps, in order
1. ~~**P1 · Slide delete acts at once with Undo**~~ done, c612832
   - why: Compose asks first and then offers Undo too
   - where: ComposeView.tsx, StudioShell.tsx
   - done when: one tap deletes; the toast's Undo brings the slide back
   - evidence: a browser run; e2e specs updated
   - verify: one checker at effort low
2. ~~**P2 · Library photo, theme and component deletes with Undo**~~ done, 5d36fa24
   - why: three delete patterns for one job
   - where: Library.tsx removeMedia and DeleteBtn rows; media-store
   - done when: each delete undoes from the toast
   - evidence: a failing-first test, then green
   - verify: one checker, then the 🚦 card on #4210
3. **P3 · Browser run of the deck delete**
   - why: the toast and boot purge are UNVERIFIED
   - where: the Studio deck menu
   - done when: delete, Undo and reload were each driven
   - evidence: screenshots
   - verify: attach them to #4210

## Gotchas met
- `ci` fails "head not built" until the PR carries the `ci:run` label (#3656).
- A decision note's status must be proposed, in-progress, blocked, shipped or superseded.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Stack fix 2 on this branch: start it from main once #4210 has its card.
