---
title: 🔍 Lente S4 (#4485)
owner: John Luke Picard · session_01DPMMjGwVFCZkJXqe5LcNuZ
branch: feat/studio-deck-style
pr: 4485
role: worker
desk: none
tags:
  - area:lente
  - line:lente
  - origin:command-center
  - pr:4485
line: feat-studio-deck-style
state: working
updated: 2026-12-23T04:05:11Z
budget: 0 agent runs (Opus)
goal: the Studio shows a deck the way the CLI exports it, front-matter style yes, in-slide style tags no
waits_on: none
unblocks: none
---

## Where it stands
Baton taken (4c8ab5d); main merged in. The S4 code is written and unit-tested in the working tree, not committed yet:
PG.deckStyleCss (lib/playground/index.js) → renderInto authorCss (single-slide-render.ts) and buildDeckRender
(deck-render.ts); lens places load on demand (docs/src/lib/lens-places.ts, the stub). Followups 2388-p2 and 2852-p3 retired.

## Open questions
None.

## Next steps, in order
1. **P1 · the Studio applies a deck's front-matter style**
   - why: the Studio drops what the CLI applies (followups 2388-p2, 2852-p3)
   - where: renderInto; buildDeckRender; lens places stub
   - done when: the 13 proof-plan claims on #4485 hold
   - evidence: Studio e2e; exported PDF dark and light, owner sign-off
   - verify: tier 2 trio: new CSS into the preview

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
