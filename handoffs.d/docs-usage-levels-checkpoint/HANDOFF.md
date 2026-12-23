---
title: 📜 relay.md · 90% usage is a checkpoint, not a stop
owner: John Luke Picard · session_01DPMMjFimyoTmdBapzmNyZ7
branch: docs/usage-levels-checkpoint
pr: 4517
role: worker
desk: none
tags:
  - area:fleet
  - line:usage-90-rule
  - origin:command-center
line: usage-90-rule
state: working
checkpoint: 97% (picard)
updated: 2026-12-23T19:35:35Z
budget: 1 agent run (Opus)
goal: Make the rulebook say a usage level is a checkpoint, never a stop
waits_on: none
unblocks: none
---

## Where it stands
The rule, tool, test and amendment are done and checker-reviewed; the grade and card remain.

## Open questions
None.

## Next steps, in order
1. **P1 · Grade and post the card**
   - why: the owner merges it, since it changes a canonical doc's meaning
   - where: this branch's PR
   - done when: the card is on the PR and the command center has `card ready`
   - evidence: green CI and the checker's grade
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
