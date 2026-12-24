---
title: 🧪 Flake worker — present-play-gap + studio-scroll-sync
owner: John Luke Picard · session_01DPMMjFoqadcUPTXj9LgWLY
branch: fix/present-play-claim-before-commit
pr: 4527
role: worker
desk: none
tags: []
line: fix-present-play-claim-before-commit
state: working
updated: 2026-12-24T14:17:38Z
budget: 0 agent runs (Opus)
goal: Root-cause fix for present-play-gap.spec.ts:13 (a Play claim dropped by an earlier commit's effects), with
waits_on: none
unblocks: none
---

## Where it stands
8e591296: present-play-claim.ts + unit failing arm + changeset. Draft PR #4527. CI repeat runs 51602649975 (repeat 20, 4 workers) and 51602698934 (repeat 20 alone) in flight. Checker plan review asks for 60 runs per arm and an instrumented probe on the fix.

## Open questions
None.

## Next steps, in order
1. **P1 · 60-run CI evidence per arm**
   - why: base rate 1 in 20; 40 greens leaves 13% chance of a false green
   - where: nightly dispatch, spec=e2e/present-play-gap.spec.ts, repeat=20 (x3 alone, x3 with workers=4)
   - done when: 120 desktop runs green, retries 0
   - evidence: run URLs + per-project counts in the PR body
   - verify: gh api repos/Laticent/lattice/actions/runs/<id>/jobs
2. **P2 · instrumented probe on the fix** (branch probe/play-gap-fixed): a log where the claim survives auto=false
3. **P3 · code-review checker, card, `card ready #4527 <sha>`**

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
