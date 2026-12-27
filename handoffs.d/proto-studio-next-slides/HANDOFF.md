---
title: ⚡ Perf 2 · instant first slide for new visitors
owner: John Luke Picard · session_01DPMMjFCDi1CX4DbtBRjmJR
branch: proto/studio-next-slides
pr: none
role: worker
desk: none
tags: []
line: studio-first-slide
state: working
updated: 2026-12-27T18:47:05Z
budget: 2 agent runs (Opus)
goal: A tap on Next during startup shows the real slide
waits_on: Perf 9's early controls and the owner's yes
unblocks: none
---

## Where it stands
Parked prototype branch, no PR: slides 2 to 6 for an early tap on Next. Read docs/scripts/proto/README.md. It starts from feat/studio-first-visit-slide (#4601), which holds the shipped work and its own current handoff.

## Open questions
None.

## Next steps, in order
1. **P2 · Build it with the early controls**
   - why: alone it helps only a tap in the few seconds between the app mounting and its first live slide
   - where: docs/scripts/proto/README.md, "Still to test"
   - done when: a failed file, fast repeated taps and an early fetch are tested
   - evidence: a table like the README's, from the built version
   - verify: docs/scripts/proto/next-slides-tap.mjs

## Gotchas met
- `serve-h2.mjs` caches files in memory: restart it after a rebuild.
- Never copy `docs/dist` while a build is running.

## Do not
- Mark the PR ready, arm auto-merge or merge: the owner has not said so.
- Push to a branch another session holds (HARD RULE #31).
