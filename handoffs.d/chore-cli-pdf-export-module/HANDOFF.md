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
updated: 2026-12-22T00:32:53Z
budget: 1 agent run (Opus), checker a3629b127c7b5d7f8, of 1–2
goal: CLI vector PDF step into lib/export/cli-pdf.js
waits_on: none
unblocks: none
---

## Where it stands
The owner approved "rerun 4440" (2026-12-21, event 16cfbb30). main b4678e85 merged in (db208949; baseline conflict), baseline re-blessed (509fc05a), and the byte matrix re-run on the merged tree: 30/30 identical against main, source and bundle. Next: CI on the new head, then the checker grades the card (draft passes --check).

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
