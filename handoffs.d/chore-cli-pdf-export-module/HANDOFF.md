---
title: ⚡ Refactor
owner: John Luke Picard · session_01DPMMjJVLgBmmut7pNBZviD
branch: chore/cli-pdf-export-module
pr: 4440
role: worker
desk: none
tags:
  - line:refactor-4277
  - plan:pr-4432
  - origin:command-center
line: refactor-4277
state: working
updated: 2026-12-21T14:19:20Z
budget: 1 agent run (Opus), checker a3629b127c7b5d7f8, of 1–2
goal: CLI vector PDF step into lib/export/cli-pdf.js
waits_on: none
unblocks: none
---

## Where it stands
Rebased on main 3981a610 (real conflict in test/quality/baseline.json, #16); baseline re-blessed in 1500ca38. The 5 new main commits touch no lattice.js, lib/ or build script, so the byte matrix still holds. Waiting on CI, then the card.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, then the 🚦 card**
   - why: the merge ask needs the card on the PR (HARD RULE #28)
   - where: PR #4440
   - done when: card posted, command center told
   - evidence: the PR body's Tests table
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- A complex function that changes file trips `quality:check` as gone + new: `npm run quality:bless` and say so in the PR.

## Do not
- Push to a branch another session holds (HARD RULE #31).
