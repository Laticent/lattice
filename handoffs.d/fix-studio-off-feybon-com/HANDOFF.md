---
title: "fix(site): stop serving the Studio at feybon.com"
owner: unsigned (FEYBON_ACTOR not set) · session_01DPMMjFk39Jmk9wKU4oEwES
branch: fix/studio-off-feybon-com
pr: 4563
role: worker
desk: none
tags: []
line: fix-studio-off-feybon-com
state: working
updated: 2026-12-26T18:28:35Z
budget: 1 agent run (Opus)
goal: feybon.com serves no Studio (/studio/ a plain 404, no forward); every site link names https://feybon.studio
waits_on: none
unblocks: none
---

## Where it stands
Code pushed (1df8b57c+, PR #4563 draft). Local proof done: unit, gates, staged copy served Pages-style (old addresses 404, kept pages clean), Studio boots at / from the feybon.studio staging, live site check fails against today's feybon.com (failing arm).

## Open questions
None.

## Next steps, in order
1. **P1 · e2e + screenshots + live journeys**
   - why: proof plan rows 6-9
   - where: docs/e2e/home-studio-links, lessons, gift-link; npm run look
   - done when: green at desktop/tablet/mobile; 1440/820/390 shots sent
   - evidence: run logs, screenshots
   - verify: run the three specs on a build:e2e build
2. **P2 · checker review and card**
   - why: the merge ask needs a graded card (#28)
   - where: PR #4563
   - done when: card posted, card ready line sent
   - evidence: the card
   - verify: npm run queue:precheck exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
