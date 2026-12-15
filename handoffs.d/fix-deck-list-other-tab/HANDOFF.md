---
title: 🗄️ Storage A3 · vault trash (7-day grace)
owner: John Luke Picard · session_01DPMMjJWB3QDMtvpRPJtJj7
branch: fix/deck-list-other-tab
pr: 4257
role: worker
desk: none
tags: []
line: fix-deck-list-other-tab
state: working
updated: 2026-12-15T14:14:10Z
budget: 0 agent runs (Opus)
goal: a deck made, renamed or deleted in one tab shows in the other tab's list without a reload
waits_on: none
unblocks: none
---

## Where it stands
- Found by the owner on a real iPhone while checking #4250. On main, not from #4250.
- Root cause: the shell's deck list is React state, re-read only after this tab's own actions; another tab's writes to
  the shared index never reach it.
- Fix so far: a `storage` listener in StudioShell.tsx re-reads the list on the deck index key (`isDeckListKey`).
- The e2e "when one tab makes or deletes a deck, the other tab lists it or drops it" is red on main (0 listed), but
  was ALSO red with the index-only fix on desktop and webkit-phone (gecko suspected too): likely the new deck's title
  reaches only the title mirror (`LIST_TITLES_LS`), so the listener now covers that key too (commit 2). Not yet
  rebuilt or rerun.

## Open questions
None.

## Next steps, in order
1. **P1 · Make the two-tab list test green**
   - why: the fix is unproven; the first version stayed red
   - where: docs/src/components/studio/StudioShell.tsx, studio-store.ts, docs/e2e/typed-text-invariant.spec.ts
   - done when: the test is green on desktop, webkit-phone and gecko, repeated and under load, and red on main
   - evidence: the runs, and tab B's menu items read out when it fails
   - verify: `cd docs && npm run build:e2e && E2E_PREBUILT=1 npx playwright test e2e/typed-text-invariant.spec.ts -g "other tab lists it" --project=desktop`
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
