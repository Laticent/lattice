---
title: 🧪 Flake — scroll-sync oracle
owner: John Luke Picard · session_01DPMMjFoqadcUPTXj9LgWLY
branch: fix/scroll-sync-slide-break-oracle
pr: 4524
role: worker
desk: none
tags: []
line: scroll-sync-oracle
state: working
updated: 2026-12-24T16:39:18Z
budget: 0 agent runs (Opus)
goal: Make the scroll-sync oracle read slides as the product does
waits_on: none
unblocks: none
---

## Where it stands
Draft PR #4524 (test only). d18b9496 fixes the oracle: each slide starts at its break, as the product reads it. 99d9871 and its follow-up fix the WebKit timeouts under load, which `main` has too: run 51607852706 (repeat=5, 4 workers) had 11 red on `main`, 9 of 70 WebKit reader-scroll runs timing out in readDownTo and 2 of 70 jump runs losing the control to its idle hide. The fix runs WebKit's script steps in one page loop and rests the pointer on the jump control before the press. Local result: 70/70 on WebKit phone and tablet, repeat=5, 4 workers. Next: CI repeat=10 alone and repeat=5 with 4 workers.

## Open questions
None.

## Next steps, in order
1. **P1 · CI evidence**
   - why: #34 green alone and under load
   - where: nightly dispatch, spec only
   - done when: both runs green on every project
2. **P2 · checker grade, then the card**

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
