---
title: "🧪 flake fix: studio-deleted Undo on a restore (gecko)"
owner: John Luke Picard · session_01DPMMjJKBk4a5rhwbdBM7Md
branch: fix/undo-restore-hydrate-race
pr: 4442
role: worker
desk: none
tags: []
line: fix-undo-restore-hydrate-race
state: working
updated: 2026-12-21T14:03:03Z
budget: 1 agent run (Opus)
goal: root-cause fix for studio-deleted.spec.ts:83 on gecko (hydrate re-lists a deck staged for delete)
waits_on: none
unblocks: none
---

## Where it stands
50af2d46: the fix (hydrate skips staged ids), unit test, new forcing e2e, changeset. Draft PR #4442. Failing arm red on main (desktop, gecko); green with the fix. Repeat-green and under-load runs in progress; a low-effort checker is reviewing the proof plan.

## Open questions
None.

## Next steps, in order
1. **P1 · Green runs, then the card**
   - why: #34 evidence, then the 🚦 card
   - where: docs/e2e/studio-deleted.spec.ts, docs/src/components/studio/deck-shelf-io.ts
   - done when: CI green, checker graded, card posted
   - evidence: green-all and green-load logs in the PR's Tests section
   - verify: npx playwright test e2e/studio-deleted.spec.ts --project=gecko

## Gotchas met
- docs/playwright.config.ts webServer runs build:e2e on every run unless a server is up: stash the fix to run a failing arm on main's code.

## Do not
- Push to a branch another session holds (HARD RULE #31).
