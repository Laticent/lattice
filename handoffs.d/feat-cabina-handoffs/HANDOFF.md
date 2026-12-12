---
title: 🧊 Cabina core K1b · H (rotated from K1)
owner: James Tiberius Kirk · session_015KSkL7j6iZqPDd1NTAJ6d2
branch: feat/cabina-handoffs
pr: 4126
role: worker
desk: none
tags:
  - area:fleet
  - line:cabina-core
  - origin:command-center
  - plan:issue-4058
  - pr:4126
line: cabina-core
state: handed off
reason: person
taker: a colleague, by npm run handoff -- restore
updated: 2026-12-12T18:44:05Z
budget: 8 of 11 agent runs (Opus)
goal: a colleague restores every session by name
waits_on: none
unblocks: K2, the approval core
shipped: "#4112: corpus 118,067 to 103,002"
read_first: issue 4058, the plan and its three H amendments
---

## Where it stands
H is committed at ebeed6c on PR 4126: the tool, the gate, the desk guard, restore and the docs. One checker graded it and all 14 findings are fixed. Restore now also skips a handoff whose baton was taken again (c89505d); the freshness gate caught that commit before this handoff, as designed.

Terms: the record is the PR's living comment, generated from this file. A person handoff is one a colleague restores in their own account.

## Open questions
None.

The cold pickup hands back with npm run handoff -- person --taker "Kirk, session_015KSkL7j6iZqPDd1NTAJ6d2" once P1 is pushed.

## Next steps, in order
1. **P1 · Rename the record's header line (cold pickup task)**
   - why: it still says Relay handoff and names card --living
   - where: tools/relay-core.js livingHeader, and its tests
   - done when: it reads Living record and names npm run checkpoint
   - evidence: relay-living and handoff tests green
   - verify: node --test test/unit/tools/relay-living.test.js
2. **P2 · Evidence for H on the card**
   - why: done-when of the H row on 4058
   - where: PR 4126 body, Evidence section
   - done when: one cold pickup and one person restore are attached
   - evidence: the restore plan, the restored session's commit
   - verify: the resumed checker grades the card
3. **P3 · cc-snapshot adopts judgePages**
   - why: the paging fix from 4084
   - where: tools/cc-snapshot.mjs, after 4084 merges
   - done when: cc-snapshot calls judgePages
   - evidence: cc-snapshot.test.js green
   - verify: node tools/cold-start-eval.mjs corpus
4. **P4 · K2 trio after the usage reset**
   - why: weekly usage past 75 percent
   - where: after about 2026-12-18 02:00 UTC
   - done when: H merged and usage reset
   - evidence: the trio's reports
   - verify: a VERY HIGH card on K2

## Gotchas met
- Pre-push build:check on a checkout older than 4042 fails on player-fonts.generated.js: run npm run build and push again.
- CLAUDE.md sits at its 4,500-token ceiling: any line added there must be paid for in the same change.

## Do not
- Push to another session's branch (HARD RULE #31).
- Touch tools/cc-snapshot.mjs before 4084 merges; it belongs to that PR.
