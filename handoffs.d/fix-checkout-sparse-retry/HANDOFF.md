---
title: "🧪 CI checkout: sparse checkout + nightly tracking (PR 2)"
owner: John Luke Picard · session_01DPMMjFVby9EeHcBriDj1gK
branch: fix/checkout-sparse-retry
pr: 4639
role: worker
desk: none
tags:
  - line:checkout-stall
  - origin:desk-flaky
line: checkout-stall
state: working
updated: 2026-12-27T22:57:13Z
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
1. **P1 live proof of the retry**
   - why: the retry must recover a failed lazy fetch
   - where: temp commit, pr-closing-keywords
   - done when: retry green, then reverted
   - evidence: run and job links in the PR body
   - verify: log shows the promisor failure
2. **P2 · nightly checkout-time tracking**
   - why: a slow checkout should raise an alarm
   - where: tools/checkout-time.mjs + a nightly
   - done when: rolling issue on p95 over 40 s
   - evidence: failing arm on a slow fixture
   - verify: alarm contract test green
3. **P3 · #4631 after merge**
   - why: owner steps 5, 6 and 9 follow merge
   - where: PR #4631
   - done when: standup and brief posted
   - evidence: the next nightly runs
   - verify: post-merge.md

## Gotchas met
- dist/ in the sandbox was stale: agent-kit-structure.test.js failed until `npm run build`.
- A retry pair with continue-on-error trips the alarm contract's outcome guard; exempted only for the exact pair.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Push to #4631 (its card is graded on 9e562ef5) unless the owner's word or a conflict requires it.
