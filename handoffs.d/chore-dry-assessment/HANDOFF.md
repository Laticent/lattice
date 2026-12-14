---
title: 🧬 DRY Desk
owner: John Luke Picard · session_01DPMMjHoeyw6hh5u6TQf2Qf
branch: chore/dry-assessment
pr: 4158
role: worker
desk: none
tags:
  - desk:dry
  - line:dry
  - plan:pr-4158
line: dry
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:13:22Z
budget: 4 agent runs (Opus)
goal: a measured DRY assessment, then the owner-approved lean plan (3 PRs) shipped with its guards
waits_on: CI green on the head, then the owner's merge of
unblocks: S2 (render paths, chart kernels) and S3 (worst functions under 50); Optimize's lib cycle row to 0
---

## Where it stands
#4158 holds S1 of the lean plan (approved, command center event 58e30cb3):

- the assessment note;
- 12 docs/src import cycles brought to 0;
- the per-area quality ratchet as a step in the CI lint job;
- each complex function held to its own score (the owner's pick (a));
- the baseline re-cut on GitHub's merge ref.

The card is HIGH, and its ceiling is `device: iPhone`. The owner's extra raise round (event da42f417) ran an iOS Simulator probe for four harness runs. The Studio's Share sheet never opened under WebDriver, so the probe never reached the save code, and it was reverted (#18). The card carries the owner's 30-second iPhone check.

## Open questions
None. The owner chose per-function complexity (a) in this session.

## Next steps, in order
1. **P1 · get CI green on the head, post the card, send `card ready #4158 <sha>`**
   - why: until it merges, main is ungated and drifts
   - where: PR 4158
   - done when: the newest `ci` check on the head is success and the card is on the PR
   - evidence: the CI run and the card comment
   - verify: `npm run queue:precheck`; if lint fails on drift, re-bless on `pull/4158/merge` (never merge main for drift, #16)
2. **P2 · after merge: post-merge standup and brief, then start S2 (render paths, chart kernels) on a new branch from main**
   - why: S2 is the shipped duplication with a correctness risk
   - where: lib/integrations/markdown-it/plugins.js, lib/runtime/index.js, lattice.js, lib/plugins/chart-family/kinds/{flowchart,state-chart,bar,stacked-bar,histogram,ep-curve}
   - done when: those clone families are gone, and the ratchet blessed down
   - evidence: the before/after quality rows
   - verify: `npm run quality:check`, a checker on lib/core and lib/engine

## Gotchas met
- GitHub runs no pull_request workflows while the PR conflicts: check `mergeable_state` when CI does not start.
- A push builds nothing without `ci:run`. Removing and re-adding the label races, so expect one cancelled run.
- Until #4158 lands, every PR merged to main can move a ratchet number. Re-bless from the merge ref.
- Every commit touching package.json or baseline.json runs the full unit suite in pre-commit (about 12 min).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge main into this branch for drift (#16). Re-bless on the merge ref instead.
