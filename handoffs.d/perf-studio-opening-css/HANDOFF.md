---
title: ⚡ Perf 2 · instant first slide for new visitors
owner: John Luke Picard · session_01DPMMjFCDi1CX4DbtBRjmJR
branch: perf/studio-opening-css
pr: none yet
role: worker
desk: none
tags: []
line: perf-studio-opening-css
state: working
updated: 2026-12-27T19:56:26Z
budget: 0 agent runs (Opus)
goal: paint the Studio's opening screen on the 11 KB of CSS it uses
waits_on: #4601 on main, and Perf 9's smaller first program
unblocks: none
---

## Where it stands
Built, tested (38 of 38 browser runs) and PARKED: not for merge. It makes the first slide 2.9 s later on slow 4G and a returning author's app 0.8 s later on a phone. Numbers and reasons: engineering/decisions/2026-12-27-studio-opening-stylesheet.md.

## Open questions
None.

## Next steps, in order
1. **P3 · Decide whether to revive it**
   - why: under 0.2 s on a first phone visit, for a first-visit-only split plus a held app start
   - where: docs/scripts/split-opening-css.mjs, docs/src/components/studio/StudioIsland.tsx, studio.astro
   - done when: slow 4G and a returning phone reload are no later than without it, or the branch is deleted
   - evidence: paired timings of builds with and without it, on fast 4G, slow 4G, reload and desktop
   - verify: npm run perf:startup with ARMS; CACHE=reload DECKS=saved40 for the returning author

## Gotchas met
With #4601 merged in, block `*.slide.json` in e2e/studio-opening-css.spec.ts: the slide fades in between its two pictures.

## Do not
- Push to a branch another session holds (HARD RULE #31).
