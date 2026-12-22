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
updated: 2026-12-22T02:33:50Z
budget: 3 agent runs (Opus)
goal: Ship slice 4 with the phone drawer and dialog proven on an iPhone
waits_on: owner
unblocks: ui-kit typography, then slice 5
---

## Where it stands
The owner chose to split the kit's phone surfaces (2026-12-21): the dialog is a card centered in
the visible area, and the bottom sheet IS the Studio's phone drawer (PHONE_DRAWER in ui/sheet.tsx).
After the owner's fourth iPhone check ("still janky", 2026-12-21) they approved a six-point plan:
pin the page under an open drawer or dialog on touch (usePagePin), focus the box not the field on
open, one focus ring, the Studio's useSheetTapHold, two realistic proof pages (/proto/sheet/ an app
shell, /proto/sheet-page/ a long page), and tests for each. All six are written; e2e 22/22 and the
failing arms are red. A red lint-coverage unit test on 69b9c5a belongs to the flake desk.

## Open questions
None.

## Next steps, in order
1. **P1 · Re-run the Simulator probe, then the card**
   - why: run 50945290802 passed 86 of 86, but its shots showed a ring around the box; fixed since
   - where: `/harness sh` with PROBE=sheet-fit DEVICES=iPhone; the command center gives the slot
   - done when: the probe passes and the shots show no ring; keyboard-up claims read UNVERIFIED
   - evidence: the harness comment on #4421 and its screenshots
   - verify: npm run card -- --check
2. **P2 · Offer to the owner: round 2's inbox on the current kit**
   - why: the owner asked to play with the inbox; only round 1's build is published
   - where: this session's scratchpad, round2/
   - done when: the owner says yes and has the link, or says no
   - evidence: the link
   - verify: open it

## Gotchas met
- iOS moves the visual viewport, not the page: a fake keyboard of "innerHeight minus N" misses the
  accessory bar, Safari's toolbar and the offset left after the keyboard closes.
- A docs page that mounts the kit sheet regroups shared chunks: ~885 B on the Studio's eager JS.
- Radix's scroll lock sets `body { position: relative !important }`: a body pin must be an inline `!important`.
- Radix's scroll lock does not stop iOS scrolling a page to a focused field; only a body pin does.
- The owner no longer tests on a phone (relayed 2026-12-21): prove it in e2e and the Simulator.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge: the owner merges through the command center.
