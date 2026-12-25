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
updated: 2026-12-25T22:55:57Z
budget: 1 agent run (Opus checker, plan + code review)
goal: fix at root the two-tab stale shelf read behind typed-text-invariant:216 (red on
waits_on: none
unblocks: none
---

## Where it stands
c30cb42a pushed, draft PR #4543. Cause: two reads of a deck from the same shelf in deck-shelf-io.ts; the older read landing first made the newer drop via the `seen` check. Fix: settleRead (newest read still out lands; a failure replays). 6 unit tests: arms red, 30/30 alone, 30/30 under load. Browser runs (desktop x5) in progress.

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
