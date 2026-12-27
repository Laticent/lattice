---
title: ⚡ Perf 3 · Compose typing in a live session
owner: John Luke Picard · session_01DPMMjHqwdwUMvPFUfBshGM
branch: feat/live-compose-typing
pr: none
role: worker
desk: none
tags: []
line: perf-compose-typing
state: working
updated: 2026-12-27T20:09:39Z
budget: 1 agent run (Opus)
goal: two people typing in Compose at once lose nothing
waits_on: 4604 to land, before a PR
unblocks: none
---

## Where it stands
Built on the branch of PR 4604 and tested in real browsers (issue 4620): Compose hands each edit to the shared text at the key, by position (`live/typed-trail.ts`). An independent hostile review is running. Typing speed in a session is not measured yet.

## Open questions
None.

## Next steps, in order
1. **P1 · Settle the review, measure typing in a session, then open the PR**
   - why: live text loss is the worst outcome here
   - where: this branch
   - done when: the findings are fixed and the PR is open from main, after 4604 lands
   - evidence: the filo-live browser runs
   - verify: `npx playwright test filo-live`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
