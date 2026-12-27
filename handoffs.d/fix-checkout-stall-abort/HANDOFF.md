---
title: "🧪 CI checkout: abort-and-retry a stalled fetch"
owner: John Luke Picard · session_01DPMMjEgeiHhhTr4iwV6E6R
branch: fix/checkout-stall-abort
pr: 4631
role: worker
desk: none
tags: []
line: checkout-stall
state: working
updated: 2026-12-27T21:53:39Z
budget: 1 agent run (Opus), checker a7dcc07e904e1072a
goal: abort a stalled checkout fetch at 60 s; checkout retries
waits_on: none
unblocks: none
---

## Where it stands
3f6d5a1c adds the 60 s stall abort to all 44 workflows with a checkout, a guard test and a gotcha entry; the forced-stall proof is in the PR body. 6f003c47 fixes the CI lint quality gate (the test header was an 8-line clone). Next: ci:run on the head, then the card.

## Open questions
None.

## Next steps, in order
1. **P1 · CI green, checkout times, card**
   - why: the owner's merge needs a graded card
   - where: PR #4631
   - done when: card on #4631, card ready sent
   - evidence: checkout times vs 16 s median
   - verify: `npm run queue:precheck` exits 0, then `npm run card`
2. **P2 · PR 2: per-job sparse checkout + nightly checkout-duration tracking**
   - why: the owner's "both extras", second PR, after PR 1 is carded
   - where: new branch from main
   - done when: carded, `card ready` sent
   - evidence: time and bytes per job, before/after
   - verify: reuse existing nightly/report tooling (#15)

## Gotchas met
- A push needs HANDOFF.md updated after each work commit (pre-push ownership guard): use npm run checkpoint, which pushes.
- Drafts never build here; label ci:run only after the push returns.

## Do not
- Push to a branch another session holds (HARD RULE #31).
