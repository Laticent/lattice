---
title: 🧪 Flake · StudioShell.test.tsx:750 load timeout
owner: John Luke Picard · session_01DPMMjHsyvkRJssZkugm8PX
branch: perf/studio-deck-pick-one-render
pr: 4189
role: worker
desk: none
tags: []
line: deck-pick-render
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T03:37:45Z
budget: 0 agent runs (Opus)
goal: one shell render fewer per deck pick
waits_on: none
unblocks: none
---

## Where it stands
- pickDeck closes the deck menu inside the pick's commit (23840cd); a Profiler test guards it (9bb79e6). #34 done: failing arm red, 5/5 green, green under load.
- docs-build was red on the route budget (+17 gzip bytes in StudioIsland): `docs/route-budget.d/4189-deck-pick-one-render.md` covers it (72c2ecd). The Coach-state follow-up is `followups.d/4189-p1-coach-state-out-of-shell.md`.
- Card checker round 1: MEDIUM, limited by evidence (jsdom only). Raise: a deck pick in real Chromium, before and after.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4189 green and post the card**
   - why: desk ruling a1
   - where: perf/studio-deck-pick-one-render
   - done when: CI green, card posted
   - evidence: commit count 3 to 2
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
