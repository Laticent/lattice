---
title: 🗄️ Storage A3 · vault trash (7-day grace)
owner: John Luke Picard · session_01DPMMjJWB3QDMtvpRPJtJj7
branch: feat/vault-trash-list
pr: 4236
role: worker
desk: none
tags:
  - line:storage-vault
  - origin:desk-storage
  - plan:issue-3581
line: storage-vault
state: working
checkpoint: 50% (picard)
updated: 2026-12-15T00:18:57Z
budget: 3 agent runs (Opus)
goal: restore deleted decks and photos from the Studio
waits_on: e2e evidence, the reviewer, the card grader
unblocks: none
---

## Where it stands
- Built and pushed, #4236 (draft): the Deleted tab beside History, reached from the deck switcher and the Library; Restore and Delete now; a restore toast with Undo. Owner's GO: command center event 14b6a2ae.
- Unit tests green; e2e 9/9 on three engines before the review. Reviewer: fix first (8 findings); fixes in the last commit, e2e rerun pending.
- Screenshots at 1440, 820 and 390, light and dark, sent to the owner (test content only).

## Open questions
None.

## Next steps, in order
1. **P1 · e2e evidence, review, card**
   - why: #34 and #28
   - where: scratchpad e2e-ev2.sh; the reviewer
   - done when: a card is posted on #4236
   - evidence: arms red, repeat and load green
   - verify: npm run queue:precheck

## Gotchas met
- The e2e fixture keeps decks in localStorage; a vault spec sets lattice-deck-storage to vault over it.
- Two Playwright runs at once fight over the web server; run one at a time.

## Do not
- Push to a branch another session holds (HARD RULE #31).
