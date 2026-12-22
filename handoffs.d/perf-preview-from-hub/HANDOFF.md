---
title: ⏱️ Typing speed S3 · start the preview from the hub
owner: John Luke Picard · session_01DPMMjDvGVTXQ8ZxLVLA6jR
branch: perf/preview-from-hub
pr: 4475
role: worker
desk: none
tags: []
line: typing-latency
state: working
updated: 2026-12-22T14:07:31Z
budget: 2 agent runs (Opus)
goal: Start the Studio preview render from the Fuoco hub frame lane, not after the shell commit (slice S3 of
waits_on: none
unblocks: none
---

## Where it stands
Committed 881c6c9 and opened draft PR #4475. A checker reviewed the plan; the code checker (a16f69077b0fdecbb) found 5 issues, all fixed and confirmed. The ci:run label is added. Census: p50 falls 6 / 10 / 27 ms at 50 / 300 / 1,000 slides, about half the estimate. Plan row 3 is partly met.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive #4475 CI green**
   - why: the card needs green
   - where: PR #4475
   - done when: every required check is green on the head
   - evidence: the PR checks
   - verify: `gh api repos/Laticent/lattice/commits/<sha>/check-runs`
2. **P2 · Card**
   - why: the merge ask
   - where: PR #4475
   - done when: queue:precheck exits 0, the same checker grades it, `npm run card` is posted, and the command center has `card ready #4475 <sha>`
   - evidence: the card comment
   - verify: `npm run queue:precheck`

## Gotchas met
- The decision index accepts only these statuses: proposed, in-progress, blocked, shipped or superseded.
- The changeset may not name `@laticent/fuoco` (it is not in PUBLISH_SET).

## Do not
- Push to a branch another session holds (HARD RULE #31).
