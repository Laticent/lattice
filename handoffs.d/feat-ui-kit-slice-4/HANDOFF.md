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
updated: 2026-12-21T21:59:37Z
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
1. **P1 · Sweep, size, push, then the owner's iPhone check of claim 13**
   - why: only a real iPhone raises a keyboard; no link before the sweep and size pass
   - where: the preview's /proto/sheet/ and /proto/sheet-page/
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
- Radix's scroll lock sets `body { position: relative !important }`: a body pin must be an inline `!important`.
- Radix's scroll lock does not stop iOS scrolling a page to a focused field; only a body pin does.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge: the owner merges through the command center.
