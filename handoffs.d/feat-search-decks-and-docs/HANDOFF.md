---
title: 🔍 Search Desk
owner: John Luke Picard · session_01DPMMjJEmqKMnKPzhsQwykP
branch: feat/search-decks-and-docs
pr: none yet
role: worker
desk: none
tags:
  - area:studio
  - desk:search
  - line:search-engine
  - origin:command-center
  - plan:pr-4118
line: search-engine
state: working
updated: 2026-12-13T19:30:41Z
budget: 0 agent runs (Opus)
goal: search slices S3 and S4 merged
waits_on: none
unblocks: none
---

## Where it stands
PR #4154 (draft). S3 3c7c455 + fix 1095250 (Delete everything erases the deck index; dead worker answers). S4 0581e5c +
fix b0cd81e (2-letter prefix on the last word, load on open, joinBase). Checker: MEDIUM before fixes. Next: #34 repeat
and load runs, mark ready, CI green, regrade, card.

## Open questions
None.

## Next steps, in order
1. **P1 · S3: search every deck in the local vault**
   - why: the owner's need: search all decks stored locally
   - where: docs/src/lib/deck-search*.ts, CommandPaletteBody.tsx, StudioShell.tsx
   - done when: every deck searchable in ⌘K; restore under 1 s at 5,000 decks (1x)
   - evidence: tools/search-bakeoff/studio-decks.mjs; e2e/studio-deck-search.spec.ts
   - verify: tier 1 checker
2. **P2 · S4: docs ⌘K on MiniSearch, Pagefind out**
   - why: the owner picked MiniSearch for the docs search too
   - where: docs/src/components/site/CommandMenu.tsx, scripts/check-search-index.mjs
   - done when: ⌘K ranks the docs graded set at 79+ NDCG
   - evidence: tools/search-bakeoff docs set; screenshots at 3 widths
   - verify: tier 1 checker

## Gotchas met
- MiniSearch prefix on a 1-2 letter word expands to the whole vault: prefix from 3 letters, 1-letter words dropped.
- loadJSONAsync is 3x slower than loadJSON; the worker uses loadJSON.

## Do not
- Push to a branch another session holds (HARD RULE #31).
