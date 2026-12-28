---
title: 🧪 fix
owner: John Luke Picard · session_01DPMMjEnBbg5uKapu9x4fXC
branch: fix/e2e-seed-waits-for-load
pr: 4663
role: worker
desk: none
tags: []
line: fix-e2e-seed-waits-for-load
state: working
updated: 2026-12-28T03:23:15Z
budget: 1 agent run (Opus)
goal: reloadAsNewTab waits for load before it seeds, so a seeded reload never opens the welcome deck (#4657)
waits_on: none
unblocks: none
---

## Where it stands
Fix and held-load test pushed (510fe183). Reproduced on main in both engines. Failing arm 16/16 red in desktop and gecko, 3/3 red in webkit-tablet. Fix 5x alone and 16x4 green in both engines, 3/3 in webkit-tablet. Callers run on every project (running now). Draft PR #4663.

## Open questions
None.

## Next steps, in order
1. **P1 · Finish evidence, code review, card**
   - why: #34 and #28
   - where: PR #4663
   - done when: CI green, checker graded, card posted, `card ready #4663 <sha>` sent to @parent
   - evidence: run logs in the PR body's Tests section
   - verify: `npm run queue:precheck`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
