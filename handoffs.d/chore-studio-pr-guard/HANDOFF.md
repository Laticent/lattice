---
title: 🧪 Studio PR guard subset
owner: John Luke Picard · session_01DPMMjDupSa4gsFnx5xKgsy
branch: chore/studio-pr-guard
pr: 4200
role: worker
desk: none
tags: []
line: chore-studio-pr-guard
state: working
updated: 2026-12-14T12:44:49Z
budget: 0 agent runs (Opus)
goal: per-PR Studio guard subset (Compose clicks, ☰ menu, lint underlines) on desktop + webkit-phone, inside studio-smoke's cap
waits_on: none
unblocks: none
---

## Where it stands
d3a31bd tags 4 desktop @smoke + 5 @phone-smoke tests and adds the webkit-phone step to studio-smoke. Local: green, 20/20 and 25/25 under load. PR #4200 open; failing-arm throwaway PR #4199 (reverts #4196 + #4156's crash fix), to close unmerged once its run reports.

## Open questions
None.

## Next steps, in order
1. **P1 · Measure and prove on CI**
   - why: the task asks for CI minutes per PR before/after and a red failing arm
   - where: PR #4200, PR #4199
   - done when: #4200 studio-smoke green with step timings in the body; #4199 red on both steps, then closed
   - evidence: run URLs and step durations in the PR body
   - verify: /tmp scratch jobtimes.sh over the run ids
2. **P1 · Checker, 🚦 card, `card ready #4200 <sha>`, report to the Flake Desk**
   - why: CLAUDE.md merge flow; CI change merges on the owner's word only
   - where: PR #4200
   - done when: card posted on the current head, command center told
   - evidence: the card comment
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
