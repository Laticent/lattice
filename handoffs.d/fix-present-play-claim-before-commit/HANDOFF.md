---
title: 🧪 Flake — present-play-gap
owner: John Luke Picard · session_01DPMMjFoqadcUPTXj9LgWLY
branch: fix/present-play-claim-before-commit
pr: 4527
role: worker
desk: none
tags: []
line: present-play-gap
state: handed off
reason: usage
updated: 2026-12-24T14:33:28Z
budget: 0 agent runs (Opus)
goal: Fix the Play claim dropped in the gap, with
waits_on: none
unblocks: none
---

## Where it stands
Fix 8e591296 is pushed in draft PR #4527, with a unit failing arm and a changeset. CI repeat on the fix: 51602649975 (repeat=20, 4 workers) passed 20/20 on desktop; 51602698934 (repeat=20 alone) was still running. Instrumented probe on the fix: branch probe/play-gap-fixed, runs 51605320568 and 51605366091 (repeat=20, 4 workers each). A probe test that hits the gap ordering prints a PGGAP log and writes pg-GAP.log. Before the fix the rate was 2 failures in 40 (51594545470, 51597737159). Stopped at usage 97%.

## Open questions
None.

## Next steps, in order
1. **P1 · 60-run CI evidence per arm**
   - why: base rate 1 in 20
   - where: nightly dispatch, repeat=20, 3 runs per arm
   - done when: 120 desktop runs green, retries 0
   - evidence: run URLs + per-project counts in the PR body
   - verify: gh api repos/Laticent/lattice/actions/runs/<id>/jobs
2. **P2 · probe the fix in CI**
   - why: show the claim surviving auto=false
3. **P3 · code review, then the card**

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
