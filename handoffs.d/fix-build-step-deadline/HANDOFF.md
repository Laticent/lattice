---
title: "🧪 fix: build step deadline (run 51949338421 hang)"
owner: John Luke Picard · session_01DPMMjHZYfSQKXN5SiPSkkr
branch: fix/build-step-deadline
pr: 4558
role: worker
desk: none
tags: []
line: fix-build-step-deadline
state: working
updated: 2026-12-26T14:58:45Z
budget: 1 agent runs (Opus)
goal: A hung tools/build.js step fails the build fast and names itself.
waits_on: none
unblocks: none
---

## Where it stands
Two commits on PR #4558: 9cdfba71 (deadline, tree kill, heartbeat, test) and 98f7a23a (settle a background step on
'exit' with a 5 s close grace, checker finding A). The checker graded HIGH pending CI; it said a green macOS and
Windows build on the head raises it to VERY HIGH. Platform dispatch 51964629500 is running on 98f7a23a. 9cdfba71 was
green on both.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, then card**
   - why: the merge ask needs a conforming card (#28)
   - where: PR #4558
   - done when: CI and platform run 51964629500 are green; the PR body is updated; the checker grades; `npm run handoff -- close`; `queue:precheck` exits 0; `npm run card` is posted
   - evidence: the check-run list and the platform job logs
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`

## Gotchas met
- Draft PRs skip CI here: mark the PR ready to run it.
- The pre-commit hook runs the whole unit suite (~12 min) when tools/ changes.
- test/unit/tools/dist-verbatim-copies.test.js pins the GUARD call-site source text.

## Do not
- Push to a branch another session holds (HARD RULE #31).
