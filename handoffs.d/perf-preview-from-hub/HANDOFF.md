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
updated: 2026-12-22T14:24:38Z
budget: 2 agent runs (Opus)
goal: The preview starts each keystroke from the hub, not the shell commit
waits_on: none
unblocks: none
---

## Where it stands
Committed 881c6c9 and opened draft PR #4475. A checker reviewed the plan; the code checker (a16f69077b0fdecbb) found 5 issues, all fixed and confirmed. CI docs-build flagged the playground +8 B (frame-scheduler.ts is shared); 659b103 declares it in the budget file. Census: p50 falls 6 / 10 / 27 ms at 50 / 300 / 1,000 slides, about half the estimate. Plan row 3 is partly met.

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
   - done when: the card is posted on #4475 and the command center has it
   - evidence: the card comment
   - verify: `npm run queue:precheck`

## Gotchas met
- The decision index accepts only these statuses: proposed, in-progress, blocked, shipped or superseded.
- The changeset may not name `@laticent/fuoco` (it is not in PUBLISH_SET).

## Do not
- Push to a branch another session holds (HARD RULE #31).
