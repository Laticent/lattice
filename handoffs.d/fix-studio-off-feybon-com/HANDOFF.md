---
title: Studio off feybon.com
owner: unsigned (FEYBON_ACTOR not set) · session_01DPMMjFk39Jmk9wKU4oEwES
branch: fix/studio-off-feybon-com
pr: 4563
role: worker
desk: none
tags: []
line: studio-off-site
state: working
updated: 2026-12-26T19:16:29Z
budget: 1 agent run (Opus)
goal: feybon.com serves no Studio; links name feybon.studio
waits_on: none
unblocks: none
---

## Where it stands
Checker findings fixed (619864e8): stage refuses a build that keeps the Studio entry, /studio/ head checks kept, live-check race and studio_url input, duplication and complexity gates clean. e2e, screenshots and live journeys done earlier.

## Open questions
- Old-domain /studio/ bookmarks now end at a 404: owner decides on a Cloudflare rule or a reworded changeset.

## Next steps, in order
1. **P1 · CI green and decision card**
   - why: the merge ask needs green CI and the open call settled
   - where: PR #4563
   - done when: CI green; decision card posted
   - evidence: check runs, the card
   - verify: gh api check-runs on the head
2. **P2 · grade and card**
   - why: the merge ask needs a graded card (#28)
   - where: PR #4563
   - done when: card posted, card ready line sent
   - evidence: the card
   - verify: npm run queue:precheck exits 0

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
