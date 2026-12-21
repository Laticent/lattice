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
updated: 2026-12-21T16:15:30Z
budget: 3 agent runs (Opus)
goal: Ship slice 4 with the phone drawer and dialog proven on an iPhone
waits_on: owner
unblocks: ui-kit typography, then slice 5
---

## Where it stands
Slice 4 is built and green up to 52006e7. After the owner's iPhone checks (bad 13, then the
design talk), the owner chose to split the kit's phone surfaces (2026-12-21): the bottom sheet is
a drawer that stands on the visible bottom and rides the keyboard full width, and the dialog is a
card centered in the visible area. That is 55a49a8, with the size note in 7525e36: studio +1,359 B,
every route under its ceiling. The e2e spec `docs/e2e/sheet-phone-fit.spec.ts` covers both, with
four failing arms red, 210/210 repeats and 112/112 under load. The Simulator harness (#1, at
52006e7) measured the keyboard-down states in real Safari 26.5. CI on 7525e36 is running.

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
