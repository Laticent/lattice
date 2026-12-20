---
title: "🧪 Flake fix: stage-guide-proportion timeout"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjEpKaXPwseubY27Kdj
branch: fix/stage-guide-proportion-steps
pr: 4400
role: worker
desk: none
tags: []
line: fix-stage-guide-proportion-steps
state: working
updated: 2026-12-20T14:01:11Z
budget: 1 agent run (Opus)
goal: Stage proportion spec stops timing out (F4)
waits_on: none
unblocks: none
---

## Where it stands
Root cause measured: F4, not a hang (reader ends at frame 1,375 of 2,813 stepped). Fix committed (ce15ea8): `readToEnd` in docs/e2e/guide-marks.ts, used by both proportion specs. Three failing arms proven locally. Local repeat/load and the CI #34 dispatch (studio-e2e-nightly, spec + repeat) are running; draft PR #4400.

## Open questions
None.

## Next steps, in order
1. **P1 · #34 evidence into the PR body**
   - why: HARD RULE #34
   - where: PR #4400 body placeholders
   - done when: local and CI repeat/load runs are green
   - evidence: run URLs and pass counts
   - verify: gh api runs for workflow 305985064 on this branch
2. **P2 · checker code review + card**
   - why: #28
   - where: PR #4400
   - done when: 🚦 card posted; desks told
   - evidence: card on PR
   - verify: PR comments

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
