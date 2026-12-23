---
title: "🧩 Deck facts store: layouts, panes, classes per deck"
owner: John Luke Picard · session_01DPMMjEtVcHiHQwompYDMMi
branch: feat/studio-deck-facts-store
pr: none yet
role: worker
desk: none
tags:
  - line:deck-facts
line: deck-facts
state: working
updated: 2026-12-23T04:33:41Z
budget: 0 agent runs (Opus)
goal: store each deck's slide layouts, classes, panes, components union and image list under its fnv fingerprint, compact and indexed (follow-up to
waits_on: command center (plan comment)
unblocks: none
---

## Where it stands
Plan measured (.scratch prototype); draft PR opened with the plan comment; no product code yet. Waiting on the command center for any owner choice in the plan.

## Open questions
None.

## Next steps, in order
1. **P1 · Facts store, lazy chunk**
   - why: a future loader asks which layouts or CSS modules a deck needs without reading every deck
   - where: docs/src/components/studio/deck-facts-store.ts (new, lazy), studio-store.ts, use-local-save.ts
   - done when: a save stores the compact record once per structural change; the index answers per layout
   - evidence: unit tests with failing arms (#34), route budget +0 eager beyond the import stub, bench numbers in the PR
   - verify: npm test in docs for the store tests; npm run build; route budget

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
