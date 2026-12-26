---
title: fix(vault) — dropped deck not in the desktop deck menu
owner: John Luke Picard · session_01DPMMjGdPpLUtDbqdL3qLmH
branch: fix/desktop-vault-dropped-deck-listed
pr: 4569
role: worker
desk: none
tags: []
line: fix-desktop-vault-dropped-deck-listed
state: working
updated: 2026-12-26T22:06:05Z
budget: 1 agent run (Opus), checker a3ea467c72f17cb8f
goal: a deck dropped or moved into Documents/Feybon/Decks/ shows in the desktop deck menu (followups.d/4566-p2)
waits_on: none
unblocks: none
---

## Where it stands
Platform proof done (warm harness runs 52011074081 Windows, 52011076398 macOS): all three probe decks are listed in the deck menu on both. #4566 merged; main merged in, followups.d/4566-p2 deleted. Root-caused and fixed in docs/src/lib/vault/desktop.ts (commit 80231ca9): (1) a move inside the folder: the old path stays live through the delete grace and the blob read tried only it; (2) CRLF: adoption refused as `exists`, dropped silently. 3 tests fail first, 20/20 alone and under load. Draft PR #4569 carries the proof plan. Checker a3ea467c72f17cb8f reviewed the plan and the code: no blocking defect; finding 1 fixed in 7c12713 (rewrite only the stored copy of the person's own bytes), finding 2 named in the plan, finding 3 (recursive list cost) accepted.

## Open questions
None.

## Next steps, in order
1. **P1 · card**: update the PR body (Platform evidence with the committed screenshots), the checker grades, `npm run handoff -- close`, `npm run queue:precheck`, `npm run card`, then send the command center `card ready #4569 <sha>` and tell the release desk.
   - done when: the card is on the PR.

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
