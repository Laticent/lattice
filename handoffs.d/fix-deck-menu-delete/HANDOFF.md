---
title: 🧪 deck menu delete on touch, no shift
owner: John Luke Picard · session_01DPMMjJKBk4a5rhwbdBM7Md
branch: fix/deck-menu-delete
pr: none yet
role: worker
desk: none
tags: []
line: deck-menu-delete
state: working
updated: 2026-12-21T18:07:02Z
budget: 0 agent runs (Opus)
goal: delete a deck on touch; no menu shift
waits_on: none
unblocks: none
---

## Where it stands
Desktop no-shift fix and touch trash (owner's pick A) committed with tests and a changeset. Failing arms red on main. Next: PR, #34 runs, screenshots, card.

## Open questions
None.

## Next steps, in order
1. **P1 · PR, proof, card**
   - why: owner wants it ASAP
   - where: StudioShell.tsx deck switcher
   - done when: card posted
   - evidence: decks.spec.ts runs
   - verify: the PR Tests section

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
