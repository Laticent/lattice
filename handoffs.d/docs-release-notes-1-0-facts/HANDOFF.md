---
title: 🚢 1.0 facts + Studio harness
owner: John Luke Picard · session_01DPMMjG7KYmc8NtrRNysgMt
branch: docs/release-notes-1-0-facts
pr: 4566
role: worker
desk: none
tags: []
line: release-1-0-facts
state: working
updated: 2026-12-26T20:35:48Z
budget: 2 agent runs (Opus), prose-checker and checker
goal: fix 1.0.0 release-doc counts; Studio evidence
waits_on: harness dispatch (macOS, Windows)
unblocks: none
---

## Where it stands
Facts PR green (ci success on 1363c94). Windows harness done: NSIS install, app "Feybon Studio", board-update.md opened through Import deck… (artifacts/measurements/windows/). A deck file dropped into Decks/ by hand is adopted by the vault index but not listed in the deck menu (finding). macOS: .dmg built and installed (Feybon Studio); round 2 (keyboard import) running.

## Open questions
None.

## Next steps, in order
1. **P1 · Studio harness runs**
   - why: release evidence for the desktop app
   - where: PR #4566 comments
   - done when: both OS screenshots in the PR body
   - evidence: harness-<os> artifacts
   - verify: look at the PNGs
2. **P2 · Pre-merge card**
   - why: the merge ask
   - where: PR #4566
   - done when: card posted, card ready sent
   - evidence: the card
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
