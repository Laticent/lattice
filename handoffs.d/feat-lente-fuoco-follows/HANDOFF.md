---
title: 🔭 Lente B2
owner: John Luke Picard · session_01DPMMjGFvyHBy25SDXrTHwf
branch: feat/lente-fuoco-follows
pr: none yet
role: worker
desk: none
tags: []
line: lente-build
state: working
updated: 2026-12-13T17:52:51Z
budget: 0 agent runs (Opus)
goal: PR 5 of
waits_on: S13 waits on PR 4 (S10) merging
unblocks: none
---

## Where it stands
Nothing committed yet on this line of work.

## Open questions
None.

## Next steps, in order
1. **P1 · S12 Fuoco follows Lente**
   - why: Lente owns ids and where a reader lands; Fuoco only holds them (state-machine note §10)
   - where: docs/src/lib/fuoco/hub.ts, outline.ts, docs/src/lib/deck-outline/deck-outline.ts, SlideRail.tsx, StudioMap.tsx, StudioShell.tsx
   - done when: hub `update({ land })` applies Lente's landing; rail and map picks carry slide ids; §10.4 renames done
   - evidence: Fuoco hub suite green; 123-slide interaction table no slower
   - verify: node/vitest on docs/src/lib/fuoco, StudioMap and SlideRail tests
2. **P2 · PR 7, S8f deck facts build** on its own branch from main
3. **P3 · S13 Compose and derived addresses** once PR 4 merges

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
