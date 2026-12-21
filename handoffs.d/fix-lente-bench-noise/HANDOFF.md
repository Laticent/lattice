---
title: 🔭 Lente · bench gates at noise + section/pane ops audit
owner: John Luke Picard · session_01DPMMjEDDToCs6NoYGGoVpp
branch: fix/lente-bench-noise
pr: 4416
role: worker
desk: none
tags: []
line: fix-lente-bench-noise
state: working
updated: 2026-12-21T01:03:59Z
budget: 3 agent runs (Opus) — scout (audit), checker (plan, low), checker (code review)
goal: npm run bench:check exits 0 reliably on main, fixed at the root (followups 4351-p1 and 4382-p1), no budget changed
waits_on: none
unblocks: none
---

## Where it stands
All code is committed and pushed (PR #4416, draft). The causes are fixed: stepped folds, the note pre-check, keystroke
retention, bench isolation and cold samples. The checker's code review is answered. B1 (the photo slide) is fixed in
20cc5f5; S4 in fc7b376; S1 and N1-N3 too. The final evidence batch is running into .scratch/pr4416/final/ (A/B in-process
x3, quiet x5, under load x5 with uptime). After it: rerun `npm run test:integration:pr` + `npm run regress` (the
first try hit the 30-minute background limit with 0 failures), fill the PR body, mark the PR ready (CI), have the same
checker grade, then post the card. Task 2 (the audit) is already reported to the command center.

## Open questions
None.

## Next steps, in order
1. **P1 · Evidence, CI, grade and card for #4416**
   - why: the owner merges only on a graded card (#28)
   - where: .scratch/pr4416/final/*.log, the PR body (/tmp scratch copy pr-body.md)
   - done when: card ready #4416 sent to the command center
   - evidence: ten bench:check logs, render slice + regress, CI green
   - verify: npm run queue:precheck exits 0

## Gotchas met
- A Bash background job is stopped at 30 minutes unless its timeout is raised (max 2 h): the integration tier needs that.
- Each commit touching lib/core runs the full unit suite in the pre-commit hook (~11 min).
- In V8 a slice of a flat string is a view that keeps the whole text alive; Map keys did not reproduce it in isolation,
  but heap snapshots of the real path did.

## Do not
- Push to a branch another session holds (HARD RULE #31).
