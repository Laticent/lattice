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
updated: 2026-12-15T14:21:59Z
budget: 1 agent runs (Opus)
goal: Move the --lenses View picker into the exported player's bar, reorder the bar, add the progress line (#4063).
waits_on: none
unblocks: none
---

## Where it stands
PR #4255 is open on head d7f200a8 with CI green on 176b05d6. The owner signed off the renders and the three placements (notes and Play after View, "1 / N" kept above 560px, no View button for one view). The owner chose to make View match the Studio's reader-view pill: the current view's icon (Glasses, or FileText for the full deck), its name and a down chevron. That is in progress. One checker review is done and its findings are fixed.

## Open questions
None.

## Next steps, in order
1. **P1 · View as the Studio's pill**
   - why: the owner chose "match Studio" for the View trigger
   - where: lib/export/player-core.mjs (lensMenu), lib/export/lens-handover.js (send view ids)
   - done when: the trigger shows the current view's icon, name and chevron at every width
   - evidence: re-rendered sign-off page, new version number sent to the command center
   - verify: node --test test/integration/export/lens-export.test.js; both goldens re-blessed
2. **P2 · Evidence, raise loop, card**
   - why: the finish line of #4063 A4
   - where: npm run evidence rows; npm run card
   - done when: the 🚦 card is on #4255 and the command center has the card-ready line with the head and level
   - evidence: the card
   - verify: npm run queue:precheck exits 0

## Gotchas met
- A comment with backticks inside player-core's runtime script breaks the template literal (build fails).
- The packed golden in test/integration/export/player-host-parity.test.js needs `npm run build` first, or the Studio host reads a stale bundle.
- Radix wraps the radio dot in an inline span; the player mirrors it or the dot sits 1px off (parity spec).

## Do not
- Push to a branch another session holds (HARD RULE #31).
