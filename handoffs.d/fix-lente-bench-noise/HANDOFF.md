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
updated: 2026-12-21T02:43:43Z
budget: 3 agent runs (Opus) — scout (audit), checker (plan, low), checker (code review)
goal: bench:check exits 0 on main, fixed at the root, no budget moved
waits_on: none
unblocks: none
---

## Where it stands
All code is committed. The PR is ready for review and CI ran once on bf8760a: lint failed on the quality gate, fixed in
26ecbbb (recordsOf under 15, deck-facts off the hub list), and docs-build failed on the route budget, declared in ff88080
(+130 B, studio). The final evidence is in .scratch/pr4416/final/: 13 bench:check runs, all green (A/B in-process x3,
quiet x5, load x5 with uptime). The local render slice and golden regress are running. Next: add the `ci:run` label so CI
rebuilds; if docs-build says more is owed than +130, raise the declaration; then the same checker grades, and the card goes on the PR.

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
