---
title: "👥 Live sessions: right slide, one guest window (#4743, #4727)"
owner: James Tiberius Kirk · session_015KSkL462w2p7V5PgZsiHbJ
branch: fix/live-click-right-slide
pr: 4743
role: worker
desk: none
tags: []
line: live-right-slide
state: working
updated: 2026-12-29T07:16:26Z
budget: 1 agent run (Opus)
goal: A pick in a live session lands on the right slide
waits_on: none
unblocks: the 1.0.0 gate (#3449)
---

## Where it stands
Taken over on the owner's word (command center event 1ffb457c-f5de-40fa-a9f5-52da9dd4f85d). The place of each change now comes from the edit itself (d1ccd77). Unit tests pass. Live and clipboard specs: Chromium 40 of 40 (the new copy-above test passed after its own typing step was fixed), Firefox 21 passed and 3 skipped, WebKit running. #4727: baton taken, the old page now lets go of its lock as it is hidden; its reload runs are next. The answer to the owner's idea is on #4735, comment 8173087677.

The checker's review found two cases worse than main; both are fixed with tests, and 72,000 richer made-up decks show none left when everyone runs this version. The recheck found a third case, several changes in one update; fixed with tests. The browser specs passed in three browsers on 03264a8 and must run once more. CI asked for the 80 start-up bytes to be declared; they are.

## Open questions
None.

## Next steps, in order
1. **P1 · Browser runs on the final head**
   - why: the fix is proven only in unit tests
   - where: docs/e2e/filo-live.spec.ts
   - done when: they pass, and the new gallery test fails without the fix
   - evidence: run output in the PR body
   - verify: cd docs && npm run test:e2e -- e2e/filo-live.spec.ts
2. **P1 · Typing runs and start-up size**
   - why: #4625 made typing safe; that must not get worse
   - where: docs/route-budget.d
   - done when: no worse than main, and the added bytes are declared
   - evidence: a table in the PR body
   - verify: the docs-build check is green
3. **P1 · Review, grade and card for #4743, then all of #4727**
   - why: both block 1.0.0
   - where: PR #4743, then branch fix/live-one-guest-window
   - done when: both cards are posted
   - evidence: the cards
   - verify: npm run queue:precheck exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
