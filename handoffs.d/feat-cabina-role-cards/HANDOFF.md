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
line: feat-cabina-role-cards
state: working
updated: 2026-12-18T17:59:07Z
budget: "1 agent run (Opus): one checker, maker-checker; it grades the card too (plan option B)"
goal: "K4 of #4058, role cards as cabina core plus Lattice overlay with a drift gate; CC under 30k, worker under 10k"
waits_on: CI on
unblocks: none
---

## Where it stands
f1f5c450 pushed and draft #4336 open. The cards build, `--check` is green, and the unit suite plus `build:check` passed in the hooks. The one checker's 9 findings are fixed in that commit. Measured: CC 57,779 → 11,342, worker 16,248 → 5,716 plus pickup.

## Open questions
None.

## Next steps, in order
1. **P1 · grade the card**
   - why: #28, the owner's word decides the merge
   - where: PR #4336
   - done when: the 🚦 card is posted at the head sha and `card ready #4336 <sha>` is sent to the command center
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
