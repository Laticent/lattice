---
title: "🧪 flake fix: studio-deleted Undo on a restore (gecko)"
owner: John Luke Picard · session_01DPMMjJKBk4a5rhwbdBM7Md
branch: fix/undo-restore-hydrate-race
pr: 4442
role: worker
desk: none
tags: []
line: undo-restore-flake
state: working
updated: 2026-12-21T14:57:12Z
budget: 1 agent run (Opus)
goal: fix the studio-deleted Undo flake at its root
waits_on: none
unblocks: none
---

## Where it stands
Fix, unit test, forcing e2e and changeset pushed on #4442. Failing arms red on main; branch green: 32/32 on 4 projects, 40/40 under load, unit 10/10 and 5/5 under load. Ghost deck shown to lose typed text on main. Next: ready for review, CI, checker code review and grade, card.

## Open questions
None.

## Next steps, in order
1. **P1 · Green runs, then the card**
   - why: #34 evidence, then the 🚦 card
   - where: deck-shelf-io.ts, studio-deleted.spec.ts
   - done when: CI green, checker graded, card posted
   - evidence: green-all and green-load logs in the PR's Tests section
   - verify: the PR Tests section

## Gotchas met
- docs/playwright.config.ts webServer runs build:e2e on every run unless a server is up: stash the fix to run a failing arm on main's code.

## Do not
- Push to a branch another session holds (HARD RULE #31).
