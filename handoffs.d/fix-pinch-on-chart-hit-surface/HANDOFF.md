---
title: 🤏 Pinch on a chart fix
owner: John Luke Picard · session_01DPMMjDtXJa5aBpP2qgzGVF
branch: fix/pinch-on-chart-hit-surface
pr: none yet
role: worker
desk: none
tags: []
line: fix-pinch-on-chart-hit-surface
state: working
updated: 2026-12-20T21:44:25Z
budget: 1 agent run (Opus checker)
goal: a pinch with one finger on a chart zooms in the Studio preview and Present
waits_on: none
unblocks: none
---

## Where it stands
Reproduced on the real build (preview + Present). Fix in docs/src/lib/preview-zoom.ts (count e.touches inside the surface; alsoOwns element) and PresentOverlay (card as alsoOwns). Unit + e2e (docs/e2e/chart-pinch.spec.ts) fail without the fix, pass with it. Proof plan in .scratch/proof-plan.md (checker-reviewed).

## Open questions
None.

## Next steps, in order
1. **P1 · Repeat/load runs, PR, checker code review + grade, 🚦 card**
   - why: the merge gate
   - where: this branch
   - done when: `card ready #N <sha> <level>` sent to the command center
   - evidence: chart-pinch.spec.ts at --repeat-each 10 and under load
   - verify: npm run queue:precheck exits 0
## Gotchas met
- The kernel createZoomGesture is inlined in the exported player (player-core.mjs:3325): touching it moves exported bytes and needs owner sign-off.
- E2E_PREBUILT=1 runs against the last `npm run build:e2e`: rebuild docs after each source change.

## Do not
- Push to a branch another session holds (HARD RULE #31).
