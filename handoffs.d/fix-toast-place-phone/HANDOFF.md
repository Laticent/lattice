---
title: 🍞 Toasts and hints (#4328)
owner: James Tiberius Kirk · session_015KSkL4YGkeRvnZK3R97ACt
branch: fix/toast-place-phone
pr: 4328
role: worker
desk: none
tags:
  - area:studio
  - claim:pr:4328
  - desk:jank
  - origin:desk-jank
  - pr:4328
line: toast-place
state: working
updated: 2026-12-19T06:16:50Z
budget: 0 agent runs (Opus)
goal: Toasts at the owner's place, never over a control or the keyboard
waits_on: the owner's iPhone keyboard check on the new head
unblocks: the one-shape notice PR (owner said yes, ef2da031)
---

## Where it stands
The phone toaster no longer moves to the top while a sheet is open (owner, 3da5ccef). Instead, an open sheet pads its
bottom by the toast's reach (`--toast-reach`, ui/toast-reach.ts; ui/panel.tsx TOAST_ROOM), so its rows end above a
bottom-center toast; on desktop, a right-hand sheet does the same under the bottom-right toast. Share's per-message
`top-center` failure toast and notify's `position` option are gone. The toaster's keyboard lift now reads the keyboard
on its own fixed layer (`--toast-kb`, ui/keyboard-inset.ts `hiddenFloor`), after the owner's real iPhone showed the
toast behind the keyboard in Compose (54526bef). The ?vvdebug overlay has a `toast` row for the next device check.

## Open questions
None open. Answered: one shape for every notice, and an icon per kind (ef2da031): their own PR after #4328 merges.

## Next steps, in order
1. **P1 · Card #4328 on the new head**
   - why: the owner merges from the command center
   - where: #4328
   - done when: CI green, checker grade, 🚦 card posted, `card ready` sent
   - evidence: e2e toast-clearance 13 cases, x10, 4 workers
   - verify: npm run queue:precheck
2. **P2 · Owner's iPhone keyboard check on the new head**
   - why: the Simulator cannot raise a keyboard
   - where: the PR preview, /studio/?vvdebug
   - done when: the toast stands above the keys after a paste in Compose
   - evidence: the owner's screenshot with the vvdebug toast row
   - verify: toast bot < visual height
3. **P3 · One shape for every notice, icon per kind**
   - why: owner said yes (ef2da031)
   - where: a new branch from main after #4328 merges
   - done when: three notices share the toast; status ink per kind
   - evidence: 1440, 820, 390 shots light and dark; contrast table
   - verify: raise loop, one checker

## Owner answers
- 7a538060-12aa-8289-96e7-ba189fbf37bc: "the toast position should be bottom right like vscode on desktop and tablet. on phone/mobile the toast should be bottom center or bottom left. maybe we lift the new slide button higher so the toast doesn't cover it."
- 3da5ccef-57c5-440a-b0db-5d347521f9a4: "the whole point of toast placement was to make sure it is at the button [bottom] center on mobile bottom right on tablet and desktop. why have we diverged from my words?"
- 54526bef-3643-8d6f-98e0-9b4f4bf7d87d: "when past **Note** ~~old~~ the keyboard hides the toast. is there a way to paste without the keyboard coming up?" (iPhone check FAILED on 612fe13)
- ef2da031-26b3-4447-ae19-8621b1baeb4c: one shape: "Yes, one shape (Rec.)"; toast icon: "Yes, per kind (Rec.)"

## Unverified
- The keyboard lift on a real iPhone (device: iPhone). The iOS Simulator cannot raise a software keyboard.

## Gotchas met
- quick-scroll.spec.ts:345 is a pre-existing flake the Flake Desk owns.
- A toast's room shortens a sheet's scroller from below. Only the control last pressed (or focused) comes back into view, and only if the room hid it: scrolling every sheet by the growth moved a sheet read at its top 86 px and scrolled by the keyboard's height (checker). Focus alone cannot name the control: Share disables its button while it works.
- ui/sheet.tsx sheetBox had durations over the implicit `transition-property: all`, so padding and keyboard lifts animated 500 ms. It now names transform and opacity.
- The Playground's two sheets scroll their own box, so their room only adds scroll space at the end.
- The motion gate (#4363) counts PresentOverlay.tsx:3227's ease-in; this PR does not touch that file.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Move a toast to the top anywhere (owner, 3da5ccef).
