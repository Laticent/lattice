---
title: "🧰 UI kit S4: tokens.css, nine fixes, kits site"
owner: John Luke Picard · session_01DPMMjHLkiVJqhhSdm6L483
branch: feat/ui-kit-slice-4
pr: 4421
role: worker
desk: none
tags:
  - line:ui-kit
line: feat-ui-kit-slice-4
state: working
checkpoint: 50% (picard)
updated: 2026-12-21T17:32:41Z
budget: 3 agent runs (Opus)
goal: Ship slice 4 with the phone drawer and dialog proven on an iPhone
waits_on: owner
unblocks: ui-kit typography, then slice 5
---

## Where it stands
The owner chose to split the kit's phone surfaces (2026-12-21): the dialog is a card centered in
the visible area (the owner: "dialog is good"), and the bottom sheet is a drawer. After the owner's
third iPhone check, the kit drawer now IS the Studio's phone drawer: PHONE_DRAWER and
TOAST_ROOM_MOBILE live in ui/sheet.tsx and ui/panel.tsx imports them (6b3a49a). Size note 028e2c2:
studio +1,315 B, every route under its ceiling. e2e covers both, with failing arms red and 400/400
repeats. A red lint-coverage unit test on 69b9c5a belongs to the flake desk (it said so).

## Open questions
None.

## Next steps, in order
1. **P1 · The owner's iPhone check of claim 13**
   - why: only a real iPhone raises a keyboard
   - where: the preview's /proto/sheet/
   - done when: the owner replies "ok 13"
   - evidence: the owner's screenshots and readout
   - verify: readout room numbers
2. **P1 · Gate the proof page, then the card**
   - why: the shipped page costs ~1.1 KB a route
   - where: ui-proof/SheetProofIsland.tsx
   - done when: e2e-only again, size note re-measured
   - evidence: measure() on main vs the PR
   - verify: npm run card -- --check

## Gotchas met
- iOS moves the visual viewport, not the page: a fake keyboard of "innerHeight minus N" misses the
  accessory bar, Safari's toolbar and the offset left after the keyboard closes.
- A docs page that mounts the kit sheet regroups shared chunks: ~885 B on the Studio's eager JS.
- `[&:has(F)]:bottom-[var(--kb)]` outranks `[&:not(.lx-docked)]:bottom-auto` and stretches the box.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge: the owner merges through the command center.
