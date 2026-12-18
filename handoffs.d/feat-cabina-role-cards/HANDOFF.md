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
updated: 2026-12-18T18:43:00Z
budget: "1 agent run (Opus): one checker, maker-checker; it grades the card too (plan option B)"
goal: K4 role cards + drift gate
waits_on: CI on
unblocks: none
---

## Where it stands
f1f5c450 is the work; 81e83da3 fixes CodeQL's 2 high alerts (a card cell now escapes `\` as well as `|`; a test uses an anchored regex). Draft #4336 is open. Cards current, `--check` green, unit suite and `build:check` passed in the hooks. The checker's 9 findings are fixed. Measured: CC 57,779 → 11,342, worker 16,248 → 5,716 plus pickup. The render evidence (integration PR slice, venue, regress) is running locally for the card.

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
- In a plain YAML value, ` #` starts a comment and cuts the value short. The gate refuses it: quote the value.
- The Cabina purity test read `tools/cabina/core` flat. It now walks subfolders.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start K5.
