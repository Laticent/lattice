---
title: 🗄️ Storage A3 · vault trash (7-day grace)
owner: John Luke Picard · session_01DPMMjJWB3QDMtvpRPJtJj7
branch: fix/deck-list-other-tab
pr: 4257
role: worker
desk: none
tags: []
line: storage
state: working
updated: 2026-12-15T14:55:35Z
budget: 0 agent runs (Opus)
goal: another tab's new deck is listed at once
waits_on: none
unblocks: none
---

## Where it stands
- Found by the owner on a real iPhone while checking #4250. On main, not from #4250.
- Root cause: the shell's deck list is React state, re-read only after this tab's own actions.
- Fix: StudioShell re-reads the list on a `storage` event for the index or the title mirror (`isDeckListKey`), and
  on `DECK_LIST_EVENT`, which `heardDeck` sends when another tab's save reaches this tab's copy.
- With the index listener alone, B listed A's second deck as "Untitled deck": its copy of the text lagged the
  title mirror. Commit 3 covers that. Green on 3 engines, under load too; route budget declared (+116).

## Open questions
None.

## Next steps, in order
1. **P1 · Make the two-tab list test green**
   - why: the fix is unproven; the first version stayed red
   - where: StudioShell.tsx, the e2e
   - done when: green on 3 engines, red on main
   - evidence: the runs, and tab B's menu items read out when it fails
   - verify: build:e2e, then the e2e -g "other tab lists it"
2. **P2 · Mark the PR ready, CI green, card**
   - why: the owner wants everything in
   - where: #4257
   - done when: CI green and a card on the PR
   - evidence: the card
   - verify: `npm run queue:precheck`

## Gotchas met
- A harness `sh` job's checkout is shallow: `git merge-base` fails, so take old files with `git show up/main:<path>`.

## Do not
- Push to a branch another session holds (HARD RULE #31).
