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
updated: 2026-12-14T02:15:41Z
budget: 4 agent runs (Opus)
goal: a measured DRY assessment, then the owner-approved lean plan (3 PRs) shipped with its guards
waits_on: "CI green on the head, then the merge of #4158"
unblocks: plan PRs 2 and 3; the lib cycle row to 0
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
   - done when: ci green on the head; card posted
   - evidence: the CI run and the card comment
   - verify: queue:precheck; drift: re-bless on the merge ref
2. **P2 · after merge: standup, then plan PR 2**
   - why: S2 is the shipped duplication with a correctness risk
   - where: render paths (#1) and the chart kernels
   - done when: those clone families are gone, and the ratchet blessed down
   - evidence: the before/after quality rows
   - verify: quality:check and a checker

## Gotchas met
- GitHub runs no pull_request workflows while the PR conflicts: check `mergeable_state` when CI does not start.
- A push builds nothing without `ci:run`. Removing and re-adding the label races, so expect one cancelled run.
- Until #4158 lands, every PR merged to main can move a ratchet number. Re-bless from the merge ref.
- Every commit touching package.json or baseline.json runs the full unit suite in pre-commit (about 12 min).

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge main into this branch for drift (#16). Re-bless on the merge ref instead.
