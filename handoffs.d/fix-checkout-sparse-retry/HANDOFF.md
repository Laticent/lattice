---
title: "🧪 CI checkout: sparse checkout + nightly tracking (PR 2)"
owner: John Luke Picard · session_01DPMMjFVby9EeHcBriDj1gK
branch: fix/checkout-sparse-retry
pr: none yet
role: worker
desk: none
tags:
  - line:checkout-stall
  - origin:desk-flaky
line: checkout-stall
state: working
updated: 2026-12-27T22:54:10Z
budget: 1 agent runs (Opus)
goal: "PR 2 of the checkout-stall line: sparse checkout per job with a retry, plus nightly checkout-time tracking"
waits_on: none
unblocks: none
---

## Where it stands
P1 committed (c54546b0): 18 sparse checkouts each retried by an identical step gated on the first's
failure; ci changes, pr-closing-keywords, triage-gate, dor-gate, apply-form-labels, platform-suites
plan, labels and model-guard go sparse; sparse-checkout-tools.test.js pins the pair and the read
closure; the nightly alarm contract exempts the exact pair. Proof plan reviewed by checker (stage 1,
six misses folded in). Merge order: after #4631 (the low-speed abort is what makes a stall fail fast).

## Open questions
None.

## Next steps, in order
1. **P1 live proof**
   - why: the retry pair must recover a failed lazy fetch on a real runner
   - where: a temporary commit on this branch setting GIT_NO_LAZY_FETCH=1 on pr-closing-keywords' first attempt, then reverted
   - done when: attempt 1 fails, the retry succeeds, the job is green; the revert is pushed
   - evidence: the run and job links in the PR body
   - verify: job log shows "could not fetch … from promisor remote" then a clean retry
2. **P2 · nightly checkout-time tracking**
   - why: a slower checkout or repeated stalls should raise an alarm, not be noticed by hand
   - where: tools/checkout-time.mjs, .github/workflows/checkout-time-nightly.yml, a unit test
   - done when: joins the nightly alarm family (rolling [checkout-time] issue, comments-only stand-down), threshold p95 > 40 s
   - evidence: failing arm on a seeded slow fixture; a local run against the real API
   - verify: nightly-alarm-contract.test.js green
3. **P3 · #4631 after merge**: 📋 standup + 🎯 brief on #4631; owner steps 5, 6, 9.

## Gotchas met
- dist/ in the sandbox was stale: agent-kit-structure.test.js failed until `npm run build`.
- A retry pair with continue-on-error trips the alarm contract's outcome guard; exempted only for the exact pair.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to #4631 (its card is graded on 9e562ef5) unless the owner's word or a conflict requires it.
