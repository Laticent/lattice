---
title: "#4150 e2e reds fixed, live title"
owner: John Luke Picard · session_01DPMMjFJWy9WmQfxAWHNPUa
branch: fix/title-lint-e2e-reds
pr: 4150
role: worker
desk: none
tags: []
line: fix-title-lint-e2e-reds
state: working
updated: 2026-12-14T16:47:28Z
budget: 0 agent runs (Opus)
goal: the layout menu title applies live, as the owner chose; CI green, card ready
waits_on: none
unblocks: none
---

## Where it stands
Nothing committed yet on this line of work.

## Open questions
None.

## Next steps, in order
1. **P1 · Card for #4150 on 81c265d**
   - why: the owner asked for the live title; the merge needs a 🚦 card
   - where: fix/title-lint-e2e-reds, docs/src/components/studio/LayoutMenu.tsx
   - done when: the checker regrades, CI is green, the card is posted, and `card ready #4150 <sha>` is sent
   - evidence: LayoutMenu.test.tsx (5 new tests, failing-first); compose-layout-button e2e 15/15
   - verify: npm run queue:precheck; CI on the head

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
