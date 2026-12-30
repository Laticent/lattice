---
title: Feybon brand kit
owner: James Tiberius Kirk · session_015KSkL7NhsEL4WXk9gqSGAT
branch: feat/brand-kit
pr: 4787
role: worker
desk: none
tags: []
line: feat-brand-kit
state: working
updated: 2026-12-30T01:21:51Z
budget: 1 agent runs (Opus)
goal: A brand kit in design/logo/ a stranger can use, plus two logo faults fixed
waits_on: the owner's pick of tile, near-black or cream
unblocks: none
---

## Where it stands
The kit, the guide, the site fix and 11 unit tests are on the branch. CI run 52654755319, on the unfixed site, fails `docs/e2e/brand-mark.spec.ts` on webkit-phone and webkit-tablet and passes it on Chromium.

## Open questions
Which tile the kit leads with. Near-black is recommended: every dot reaches 3:1 there, and gold, amber and olive don't on cream.

## Next steps, in order
1. **P1 · Get the fixed site green on WebKit, then the card**
   - why: the fault only shows in WebKit, which this sandbox can't run
   - where: `studio-e2e-nightly.yml` dispatched on `feat/brand-kit` with `spec=e2e/brand-mark.spec.ts`
   - done when: the spec passes on every project, and the checker has graded the PR
   - evidence: the run's URL in the PR body
   - verify: read the e2e shards of the run

## Gotchas met
PNG icons differ slightly between Chromium builds: don't commit a re-run of `tools/make-pwa-icons.js` when the symbol hasn't changed.

## Do not
- Push to a branch another session holds (HARD RULE #31).
