---
title: 🔭 Lente A4
owner: John Luke Picard · session_01DPMMjGVJ9BVt7xMjvYF3sM
branch: feat/lente-view-picker
pr: 4255
role: worker
desk: none
tags: []
line: lente
state: working
updated: 2026-12-15T14:24:52Z
budget: 1 agent runs (Opus)
goal: View picker in the player bar (#4063)
waits_on: none
unblocks: none
---

## Where it stands
PR #4255. The owner signed off the renders and the three placements, and chose the Studio's View pill (built). A second review of the icon and pill commits found the pill squeezed on narrated phone bars, the title vanishing beside a long view name, and no `webkitfullscreenchange`; all three are fixed with tests that fail without them. The card's first grade was MEDIUM (unreviewed commits; the owner had not seen the pill); this is raise round 1. Four Studio e2e specs fail on main too; the 🧱 line went to the command center.

## Open questions
None.

## Next steps, in order
1. **P1 · Push, then renders version 5**
   - why: the phone pill changed after v4
   - where: the sign-off artifact
   - done when: v5 sent to the command center
   - evidence: the version number
   - verify: open the link
2. **P2 · Regrade and card**
   - why: the raise loop, round 1
   - where: the same grading checker
   - done when: the card is on #4255
   - evidence: the 🚦 card
   - verify: npm run queue:precheck

## Gotchas met
- A comment with backticks inside player-core's runtime script breaks the template literal (build fails).
- The packed golden in test/integration/export/player-host-parity.test.js needs `npm run build` first, or the Studio host reads a stale bundle.
- Radix wraps the radio dot in an inline span; the player mirrors it or the dot sits 1px off (parity spec).

## Do not
- Push to a branch another session holds (HARD RULE #31).
