---
title: 🔭 Lente · bench gates at noise + section/pane ops audit
owner: John Luke Picard · session_01DPMMjEDDToCs6NoYGGoVpp
branch: fix/lente-bench-noise
pr: 4416
role: worker
desk: none
tags: []
line: lente-bench-gates
state: working
updated: 2026-12-21T04:15:22Z
budget: 3 agent runs (Opus) — scout (audit), checker (plan, low), checker (code review)
goal: bench:check exits 0 on main, fixed at the root, no budget moved
waits_on: none
unblocks: none
---

## Where it stands
All code is committed (head 45ebdb1). CI is green on 46bb843; 45ebdb1 changes only a comment and adds a followup.
The checker's grade is HIGH, limited by Evidence; this is raise round 1 of 2. Done in the round: regress (150 drifts,
identical on main: regress-attribution.txt), venue conformance --strict exit 0, and row 16 moved to its own followup.
Left: the Studio on head in Chromium, WebKit and Gecko (.scratch/pr4416/studio3/run.cjs); the render slice rerun
cleanly on head; saved logs for the 20x repeat run and the photo-slide timings; then the regrade and the card.

## Open questions
None.

## Next steps, in order
1. **P1 · Evidence, CI, grade and card for #4416**
   - why: the owner merges only on a graded card (#28)
   - where: .scratch/pr4416/final/ and the PR body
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
