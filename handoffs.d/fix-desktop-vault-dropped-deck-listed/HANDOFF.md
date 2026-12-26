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
updated: 2026-12-26T21:19:20Z
budget: 1 agent run (Opus), checker a3ea467c72f17cb8f
goal: a deck dropped or moved into Documents/Feybon/Decks/ shows in the desktop deck menu (followups.d/4566-p2)
waits_on: none
unblocks: none
---

## Where it stands
Root-caused and fixed in docs/src/lib/vault/desktop.ts (commit 80231ca9): (1) a move inside the folder: the old path stays live through the delete grace and the blob read tried only it; (2) CRLF: adoption refused as `exists`, dropped silently. 3 tests fail first, 20/20 alone and under load. Draft PR #4569 carries the proof plan. Checker a3ea467c72f17cb8f reviewed the plan and the code: no blocking defect; finding 1 fixed in 7c12713 (rewrite only the stored copy of the person's own bytes), finding 2 named in the plan, finding 3 (recursive list cost) accepted.

## Open questions
None.

## Next steps, in order
1. **P1 · platform proof**: ask the command center to dispatch the warm harness (harness=4569, windows-2025 and macos-26). The `/harness sh` blocks are drafted in `.scratch/harness-win.md` and `.scratch/harness-mac.md` (not committed: copy them from the PR's comments once posted). Screenshots go in the PR body as <img>; add the run artifact links.
   - done when: all three probe decks are LISTED on both OSes, and the CRLF file has 0 CR bytes with its mtime unchanged.
2. **P1 · card**: the same checker grades; `npm run handoff -- close`; `npm run queue:precheck`; `npm run card`; send the command center `card ready #4569 <sha>`; tell the parent session (release desk).

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
