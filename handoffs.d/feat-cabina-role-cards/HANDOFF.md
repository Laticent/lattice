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
Head 4b9b7ff7 is green: CI, CodeQL, golden-diff. Render evidence: integration 429 ok and 0 failed; venue passes; regress shows 151 cross-machine drifts and 0 render inputs changed. The checker graded it HIGH, limited by Evidence (no cold session had acted from the cards). Raise round 1 ran a cold command center (correct: armed nothing, refused both stale claims; 11,643 process tokens) and a cold worker (correct plan, 9,094 tokens, but it skipped the card). Fix: `pickup` now prints READ FIRST <card> as line 2, and CLAUDE.md spells out both card paths. Next: regrade with the same checker, then close, precheck, card.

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
