---
title: "🔁 Takeover · #4324 #4338 #2058"
owner: unsigned (LATTICE_ACTOR not set) · session_01DPMMjGi7L6F8gYc3mYBC34
branch: docs/guide-addressing-design
pr: 4324
role: worker
desk: none
tags:
  - line:takeover-unowned-1220
  - pr:4324
line: guide-addressing
state: working
updated: 2026-12-20T15:22:48Z
budget: 0 agent runs (Opus)
goal: The Guide names its marks by declaration, not inference.
waits_on: CI on the merge of main
unblocks: S3 addresses
---

## Where it stands
Taken over on the owner's relayed word (command center session_01DPMMjHboqSrg81guj7AHeg, event
23026b2a-f4b4-413a-bd6c-f2cc12cc2e38: "take over #4324 and #4338 and #2058"). Main merged in at 04e8974:
five conflicts with #4368 (a declared handle never grows) resolved by keeping both sides. The build, the
present-guide vitest suite (242) and test/integration/export/guide-proportion.test.js pass locally. The
owner's export sign-off on the renders is recorded on the PR (claim 6).

## Open questions
None.

## Next steps, in order
1. **P1 · Green CI and a new card on the merge head**
   - why: the owner's merge word binds to a head; the old card was on 807e0b7
   - where: PR #4324
   - done when: CI green, queue:precheck exits 0, card posted, card ready sent to the command center
   - evidence: the checker's grade on the new head
   - verify: npm run card -- --check

## Gotchas met
- The handoff folder must be closed (npm run handoff -- close) before the merge ask.

## Do not
- Push to a branch another session holds (HARD RULE #31).
