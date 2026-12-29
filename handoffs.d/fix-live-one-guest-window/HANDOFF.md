---
title: "👥 Live sessions: right slide, one guest window (#4743, #4727)"
owner: James Tiberius Kirk · session_015KSkL462w2p7V5PgZsiHbJ
branch: fix/live-one-guest-window
pr: 4727
role: worker
desk: none
tags: []
line: live-one-guest
state: working
updated: 2026-12-29T09:39:37Z
budget: 1 agent run (Opus), shared with
goal: Two guest windows double no line
waits_on: none
unblocks: the 1.0.0 gate (#3449)
---

## Where it stands
Every measurement and browser suite is done (counts in the PR body). A guest who reloads no longer waits for the browser lock. The message for the refused window stays 15 seconds. Left: the checker's grade and the card.

## Open questions
None.

## Next steps, in order
1. **P1 · Grade and card**
   - why: it blocks 1.0.0
   - where: PR #4727
   - done when: the card is posted; it names #4710
   - evidence: the card
   - verify: npm run queue:precheck exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
