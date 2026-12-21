---
title: ⚡ CI speed · find the tests that got slow (nightly shards + docs-test)
owner: John Luke Picard · session_01DPMMjGF1REUdqJhmdvvZyU
branch: chore/slow-tests-census
pr: 4454
role: worker
desk: none
tags: []
line: ci-speed
state: working
updated: 2026-12-21T18:35:32Z
budget: 1 agent run (Opus), one checker
goal: speed up slow nightly legs and docs-test
waits_on: none
unblocks: none
---

## Where it stands
Draft PR #4454, 3 commits: shard weights re-blessed (legs planned 36.4 min each), rendered-index corpus rendered once per size (139 s -> 86 s), the never-loading capture arm waits 15 s via an e2e-only hook (66-78 s -> 19-24 s), present-guide/delivery step 25 frames a call (4.0 -> 1.4 min). Checker reviewed (no defects; claim 2 lowered to MEDIUM). Owner question posted as a decision card, ask #4454 sent.

## Open questions
The suite grows ~7 test-min a night; these fixes buy about a week. Structural options (recording only on failure, one shared site build, more legs, higher step limit) go to the owner via the command center.

## Next steps, in order
1. **P1 · checker findings, then the card**
   - why: HARD RULE #28
   - where: PR #4454
   - done when: card posted, `card ready #4454 <sha>` sent
   - evidence: proof-plan rows 1, 3-6 run; row 2 is post-merge
   - verify: npm run queue:precheck
2. **P2 · owner question on growth**
   - why: fixes buy ~1 week of headroom
   - where: command center
   - done when: one plain-words question sent with numbers
   - evidence: census tables in the PR body
   - verify: n/a

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
