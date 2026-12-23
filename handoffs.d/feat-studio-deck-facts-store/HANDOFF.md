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
updated: 2026-12-23T04:59:48Z
budget: 0 agent runs (Opus)
goal: store each deck's layouts, classes and panes under its fingerprint
waits_on: none
unblocks: none
---

## Where it stands
Code done in two commits (e67c4ec store + stub, a067394 checker fixes: catalog key, stale-mirror drop). Unit 33/33, failing arms, repeat and load green; route budget +168 B declared; built-Studio browser check passed (.scratch/studio-facts-check.mjs). Next: push, ci:run label, CI green, same checker (a78845cd6366939f7) grades the card, close handoff, 🚦 card.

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
