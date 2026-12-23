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
updated: 2026-12-23T04:38:39Z
budget: 0 agent runs (Opus)
goal: store each deck's slide layouts, classes, panes, components union and image list under its fnv fingerprint, compact and indexed (follow-up to
waits_on: none (defaults stated; a command-center answer may change the image list)
unblocks: none
---

## Where it stands
Plan comment posted on #4491 (issuecomment-7979580933) and sent to the command center; checker a78845cd6366939f7 reviewed it, and its holes are fixed. Code starts on the defaults: image list = shown slides' image sources, once each; no background fill. Prototype in .scratch/facts-*.mjs (not committed).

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
