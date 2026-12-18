---
title: 🧊 Cabina core K4 · role cards + drift gate
owner: James Tiberius Kirk · session_015KSkL4LdGPAuEvXhm2ZMva
branch: feat/cabina-role-cards
pr: 4336
role: worker
desk: none
tags:
  - area:fleet
  - line:cabina-core
  - origin:command-center
  - plan:issue-4058
line: cabina-k4
state: working
updated: 2026-12-18T19:36:25Z
budget: "1 agent run (Opus): one checker, maker-checker; it grades the card too (plan option B)"
goal: K4 role cards + drift gate
waits_on: CI on
unblocks: none
---

## Where it stands
Work: f1f5c450; CodeQL fix 81e83da3; 7aa24ca5 merges main for 2119783f (#4326, the earlier-calls rule). The drift gate caught that change on the merge ref, and both cards now carry it. The same commit splits `combine` and dedupes a test header for `quality:check`. Local lint, `build:check`, `quality:check` and the unit suite pass. Measured: CC 57,779 → about 11.4k, worker 16,248 → about 5.8k plus pickup. The render evidence timed out at 1 h (328 suites ok, 0 failed) and is to be rerun.

## Open questions
None.

## Next steps, in order
1. **P1 · grade the card**
   - why: #28, the owner's word decides the merge
   - where: PR #4336
   - done when: 🚦 card posted at head; card ready sent
   - evidence: the checker's grade on the card
   - verify: `npm run queue:precheck` exits 0 after `npm run handoff -- close`
2. **P2 · drive CI green on #4336**
   - why: green is the floor
   - where: PR #4336
   - done when: every required check is green
   - evidence: the PR's check runs
   - verify: `gh api repos/laticent/lattice/commits/<sha>/check-runs`

## Gotchas met
- A cited doc changing on `main` fails this PR's CI on the merge ref: merge `main` for that commit, re-read the rule, update the rows, then `npm run role-cards -- --stamp`.
- A merge commit's subject must also be `area(scope): summary`.
- In a plain YAML value, ` #` starts a comment and cuts the value short. The gate refuses it: quote the value.
- The Cabina purity test read `tools/cabina/core` flat. It now walks subfolders.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start K5.
