---
title: "👥 Live sessions: right slide, one guest window (#4743, #4727)"
owner: James Tiberius Kirk · session_015KSkL462w2p7V5PgZsiHbJ
branch: fix/live-one-guest-window
pr: 4727
role: worker
desk: none
tags: []
line: live-one-guest-window
state: working
updated: 2026-12-29T05:41:02Z
budget: 1 agent run (Opus), shared with
goal: A second window of a guest's browser no longer doubles every line
waits_on: none
unblocks: the 1.0.0 gate (#3449)
---

## Where it stands
Taken over on the owner's word (command center event 1ffb457c-f5de-40fa-a9f5-52da9dd4f85d). A guest who reloads no longer waits for the browser lock: under load WebKit answered a median 2.3 s after the page could have connected (30 runs a side; line gone at the end 13 of 25 on main, 7 of 26 with the version before this one). The window goes back in at once and leaves only if another window got the seat. 182 tests in `live-controller.test.ts` pass.

## Open questions
None.

## Next steps, in order
1. **P1 · Rerun the reload test and count two guest windows again**
   - why: the reload code changed after the last count
   - where: `.scratch/p9/run/f/after.sh` in the session's own checkout
   - done when: 30 reloads a side are level with main, and two windows double nothing in 20 runs each in WebKit and Chromium
   - evidence: a table in the PR body
   - verify: `python3 run/f/ronlysum.py`
2. **P1 · Live specs, review, grade and card**
   - why: it blocks 1.0.0
   - where: PR #4727
   - done when: the card is posted; it names #4710
   - evidence: the card
   - verify: npm run queue:precheck exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
