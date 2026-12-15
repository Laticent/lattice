---
title: 🗄️ Storage A3 · tab sync
owner: John Luke Picard · session_01DPMMjJWB3QDMtvpRPJtJj7
branch: fix/two-tab-dropped-sync
pr: none yet
role: worker
desk: none
tags:
  - line:storage
  - area:studio
line: tab-sync
state: working
updated: 2026-12-15T07:34:47Z
budget: 0 agent runs (Opus)
goal: a tab always shows another tab's save of the open deck
waits_on: none
unblocks: none
---

## Where it stands
Reproducing on Windows Edge (typed-text-invariant.spec.ts:269 failed in run 49465984309; 30/30 green on Linux Chromium and WebKit under load).

## Open questions
None.

## Next steps, in order
1. **P1 · Reproduce on Edge, then fix at the root**
   - why: tab A never showed tab B's save (Edge, iPhone)
   - where: deck-shelf-io.ts watch, deck-shelf-shell.ts merge
   - done when: a test red on main goes green
   - evidence: Edge harness with --repeat-each
   - verify: the Windows harness on this PR

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
