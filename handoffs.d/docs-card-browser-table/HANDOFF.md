---
title: Browser table on every pre-merge card
owner: John Luke Picard · session_01DPMMjESfqYzRct1VBpAVTS
branch: docs/card-browser-table
pr: 4692
role: worker
desk: none
tags: []
line: docs-card-browser-table
state: working
updated: 2026-12-28T12:15:32Z
budget: 0 agent runs (Opus)
goal: make the browser-by-browser table a standard part of every 🚦 card (PR
waits_on: none
unblocks: none
---

## Where it stands
Nothing committed yet on this line of work.

## Open questions
None.

## Next steps, in order
1. **P1 · Grade, card, report**
   - why: the owner asked for the table on every card; the merge ask needs a graded card
   - where: PR #4692, branch docs/card-browser-table, draft card YAML in .scratch/card-4692.yml
   - done when: CI green, the checker's grade is on the card, `npm run card` posted it, `card ready #4692 <sha>` sent
   - evidence: `npm run card -- .scratch/card-4692.yml --check` prints OK
   - verify: the 🚦 comment on #4692 names the head sha

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
