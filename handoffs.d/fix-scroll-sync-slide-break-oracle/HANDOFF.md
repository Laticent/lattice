---
title: 🧪 Flake — scroll-sync oracle
owner: John Luke Picard · session_01DPMMjFoqadcUPTXj9LgWLY
branch: fix/scroll-sync-slide-break-oracle
pr: 4524
role: worker
desk: none
tags: []
line: scroll-sync-oracle
state: handed off
reason: usage
updated: 2026-12-24T14:36:18Z
budget: 0 agent runs (Opus)
goal: Make the scroll-sync oracle read slides as the product does
waits_on: none
unblocks: none
---

## Where it stands
Commit d18b9496 is in draft PR #4524 (test only). Failing arm: a 2 px sweep where the old oracle disagrees 4-8/40 and the new one 0/40 (probe in the PR body). Local runs: 50/50 alone, 75/75 under load. CI repeat=10 alone (51598528120) passed every project. CI repeat=5 with 4 workers (51598585223) is RED on webkit-tablet (3 failed) and webkit-phone (about 9 failed). They are timeouts, not oracle mismatches: readDownTo's 70 px loop runs past the 60 s test budget, and the quick-scroll button hides before :229 clicks. Not yet checked: whether main fails the same way under that load. The checker's code review held up the oracle; it blocks the card on the under-load claim. Stopped at usage 97%.

## Open questions
None.

## Next steps, in order
1. **P1 · WebKit under load**
   - why: #34 green under load fails on WebKit
   - where: readDownTo step budget, spec :186
   - done when: repeat=5 workers=4 green on WebKit
2. **P2 · trim the slideAtLine comment** (checker nit)
3. **P3 · code review, then the card**

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
