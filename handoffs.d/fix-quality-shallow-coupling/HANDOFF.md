---
title: ⚡ Optimize Desk
owner: John Luke Picard · session_01DPMMjECXHhtZHgH2NZ1qy6
branch: fix/quality-shallow-coupling
pr: 4143
role: worker
desk: none
tags:
  - desk:optimize
  - area:fleet
  - origin:command-center
line: quality-tools
state: working
updated: 2026-12-13T19:16:06Z
budget: 0 agent runs (Opus)
goal: quality runs in a shallow clone
waits_on: none
unblocks: an honest quality baseline question for the owner
shipped: none yet
read_first: engineering/quality-assessment.md §Reading the results
---

## Where it stands
Two commits pushed: 702f2ff (change coupling skips the shallow-boundary commits; it crashed with a Map
overflow on 12,966 files) and 1682c7a (complexity and jscpd skip `vendor/`). Draft PR #4143. CI not run yet.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4143 to the merge gate**
   - why: `npm run quality` crashes in every cloud session
   - where: fix/quality-shallow-coupling, PR #4143
   - done when: green, graded, card posted
   - evidence: PR body table; failing arm
   - verify: quality --check runs to the end

## Gotchas met
- The pre-commit unit suite takes 10 to 13 minutes here. Give a background commit a 30-minute limit, not 10.
- `quality --check` still exits 1 against the July baseline. That is drift, not this PR; re-blessing is the owner's call.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Re-bless test/quality/baseline.json upward without the owner's word (it loosens a budget).
