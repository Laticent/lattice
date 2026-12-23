---
title: "🧩 Deck facts store: layouts, panes, classes per deck"
owner: John Luke Picard · session_01DPMMjEtVcHiHQwompYDMMi
branch: feat/studio-deck-facts-store
pr: 4491
role: worker
desk: none
tags:
  - line:deck-facts
line: deck-facts
state: working
updated: 2026-12-23T04:40:27Z
budget: 0 agent runs (Opus)
goal: store each deck's layouts, classes and panes under its fingerprint
waits_on: none
unblocks: none
---

## Where it stands
Plan comment posted on #4491 (issuecomment-7979580933) and sent to the command center; checker a78845cd6366939f7 reviewed it, and its holes are fixed. Code starts on the defaults: image list = shown slides' image sources, once each; no background fill. Prototype in .scratch/facts-*.mjs (not committed).

## Open questions
None.

## Next steps, in order
1. **P1 · Facts store, lazy chunk**
   - why: a loader can ask what a deck needs
   - where: studio/deck-facts-store.ts, use-local-save.ts
   - done when: one write per burst; index answers
   - evidence: unit tests (#34), route budget
   - verify: docs unit tests, npm run build

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
