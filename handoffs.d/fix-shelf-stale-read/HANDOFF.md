---
title: 🧪 typed-text:216 two-tab stale deck
owner: John Luke Picard · session_01DPMMjHZoXuK8uJJ6tq4mQe
branch: fix/shelf-stale-read
pr: 4543
role: worker
desk: none
tags: []
line: fix-shelf-stale-read
state: working
updated: 2026-12-26T00:19:38Z
budget: 1 agent run (Opus checker, plan + code review)
goal: fix the two-tab stale shelf read behind typed-text-invariant:216
waits_on: none
unblocks: none
---

## Where it stands
c30cb42a pushed, draft PR #4543. Cause: two reads of a deck from the same shelf in deck-shelf-io.ts; the older read landing first made the newer drop via the `seen` check. Fix: settleRead (newest read still out lands; a failure replays). 6 unit tests: arms red, 30/30 alone, 30/30 under load. Browser: desktop 70/70, gecko+webkit-phone :216 10/10. CI lint quality fix pushed (2f7ca603). Checker graded MEDIUM (core claim unit-only); raising: e2e with readGate, arm red 3/3 in two real tabs; head: e2e x10 alone, x10 load, engines x5, unit x30 alone/load all green. Quality complexity fix (heardRemoved).

## Open questions
None.

## Next steps, in order
1. **P1 · browser evidence, then the card**
   - why: proof plan claim 6
   - where: typed-text-invariant, deck-vault e2e
   - done when: e2e green; card on #4543
   - evidence: PR body, Tests
   - verify: playwright, --repeat-each=5

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
