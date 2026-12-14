---
title: Studio action semantics audit
owner: John Luke Picard · session_01DPMMjH8ajfeHPJKJjCpGeX
branch: claude/studio-delete-undo
pr: 4210
role: worker
desk: none
tags: []
line: studio-delete-undo
state: handing-off
updated: 2026-12-14T15:20:00Z
budget: 4 agent runs (Opus)
goal: fix 1 of the action-semantics plan, deletes act at once with Undo
waits_on: none
unblocks: fixes 2 to 4 of the plan in the 2026-12-14 action-semantics note
---

## Where it stands
Deck delete is done: it stages the deck, shows a toast with Undo, and purges the data after the window ends (or at the next boot). Five store tests, with a failing arm. Not yet driven in a browser.

## Open questions
None. The owner chose all four fixes, in order (relayed by the command center, 2026-12-14).

## Next steps, in order
1. **P1 · Slide delete acts at once with Undo**
   - why: Compose asks first and then offers Undo too
   - where: ComposeView.tsx askDelete and remove; StudioShell.tsx opDelete, onComposeChange, showUndo
   - done when: one tap deletes; the toast's Undo brings the slide back
   - evidence: a browser run, plus updated e2e specs that name "Confirm delete slide"
   - verify: one checker at effort low
2. **P2 · Library photo, theme and component deletes with Undo**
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
