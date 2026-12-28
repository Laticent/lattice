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
updated: 2026-12-28T01:55:55Z
budget: 1 agent run (Opus)
goal: two people typing in Compose at once lose nothing
waits_on: the decision on PR 4625
unblocks: none
---

## Where it stands
Paused, and replaced for the session code. The current fix for issue 4620 is on `fix/live-compose-lost-letters` (head 2bc8b23a), which builds on PR 4625. PR 4625 is on hold: its head 469f42a4 can delete a co-editor's new words. The desk is choosing how it goes on. This branch keeps only the earlier version, built on PR 4604.

## Open questions
None here. PR 4625's three options are with the optimize desk.

## Next steps, in order
1. **P1 · Finish the fix on `fix/live-compose-lost-letters`, once PR 4625 is settled**
   - why: live text loss is the worst outcome here
   - where: `fix/live-compose-lost-letters`, not this branch
   - done when: it is rebased on what PR 4625 becomes, the 20-run table and a fresh review are done, and its PR is open from main
   - evidence: the filo-live browser runs
   - verify: `npx playwright test filo-live`

## Gotchas met
None.

## Do not
- Open a PR from this branch: its session code is out of date.
- Push to a branch another session holds (HARD RULE #31).
