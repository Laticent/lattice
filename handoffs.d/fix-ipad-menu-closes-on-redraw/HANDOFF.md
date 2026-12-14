---
title: 🧪 Flake · iPad ☰ menu closes on redraw
owner: John Luke Picard · session_01DPMMjEcMFHqYfEWkA9H1c7
branch: fix/ipad-menu-closes-on-redraw
pr: 4169
role: worker
desk: none
tags:
  - desk:flaky
  - area:studio
line: ipad-menu-redraw
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T02:12:39Z
budget: 0 agent runs (Opus)
goal: the ☰ menu opened during load stays open on iPad;
waits_on: none
unblocks: none
---

## Where it stands
- Local WebKit, Chromium, and Chromium at 12x CPU throttle: the menu opens and stays open; at 12x it opens 5.4 s after the tap (lazy body chunk). No close reproduced.
- The pre-paint skeleton's inert ☰ stays up ~2.3 s; the real trigger exists from ~1.2 s.
- Added `docs/scripts/ios-safari/menu-open-probe.js` (PROBE=menu-open, iPad only): opens ☰ at the first live trigger and logs a 30 s timeline.
- Local failing arm for one candidate: a <700px flip for two frames closes the open ☰ for good (StudioShell `if (mobile) setMenuOpen(false)`).
- Harness ready on #4169 (run 49186345363); posted `/harness sh` running PROBE=menu-open 3x on the iPad (comment 7685098748). Awaiting reply.

## Open questions
None.

## Next steps, in order
1. **P1 · Get the iPad simulator timeline**
   - why: no local engine reproduces; root cause needs the real surface
   - where: harness on #4169, PROBE=menu-open
   - done when: the timeline names what closes or withholds the menu
   - evidence: harness reply comment on #4169
   - verify: read the probe JSON steps
2. **P2 · Fix in product, failing arm, then coordinate removal of #4153's retry with desk:storage**
   - why: #33
   - where: `docs/src/components/studio/StudioShell.tsx` overflowMenu
   - done when: probe green on sim, retry removed in one PR
   - evidence: #34 trio in PR body
   - verify: harness run

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
