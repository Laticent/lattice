---
title: "🧪 Flake fix: stage-guide-proportion timeout"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjEpKaXPwseubY27Kdj
branch: fix/stage-guide-proportion-steps
pr: 4400
role: worker
desk: none
tags: []
line: flake-stage-guide
state: working
updated: 2026-12-20T14:42:38Z
budget: 1 agent run (Opus)
goal: Stage proportion spec stops timing out (F4)
waits_on: none
unblocks: none
---

## Where it stands
Root cause: F4. The reader ends at frame 1,375 of the 2,813 stepped, and each runFor is a traced round trip (the nightly traces every test). Fix: readToEnd steps in batches of 25 until Play is back on the last slide. Marks are byte-identical at batch 1 and 25. CI repeat=10 on ce15ea8 green (Stage 2.0 min, Present 3.2 min, before batching). Batching (33a20c2) needs local repeat/load plus CI.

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
