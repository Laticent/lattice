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
updated: 2026-12-23T05:01:45Z
budget: 0 agent runs (Opus)
goal: store each deck's layouts, classes and panes under its fingerprint
waits_on: none
unblocks: none
---

## Where it stands
Code and checker fixes pushed; tests green. Next: CI, grade, card.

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
