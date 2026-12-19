---
title: 🎞️ Motion contract
owner: James Tiberius Kirk · session_015KSkL86HBeb6w96rfQoi8S
branch: claude/motion-panels
pr: 4379
role: worker
desk: none
tags:
  - line:motion-contract
line: motion-panels
state: working
checkpoint: 90% (kirk)
updated: 2026-12-19T13:36:48Z
budget: 2 agent runs (Opus)
goal: PR 2 of the motion contract, every moving panel, merged with a 🚦 card
waits_on: CI on 225a1961, then the card
unblocks: none
---

## Where it stands
#4379 holds all of PR 2:
- sheets reverse mid-slide (transitions, `lx-hold`);
- phone sheets swipe to close (lazy gesture, `swipe-dismiss-hook.ts`);
- overlays ease out with faster exits;
- reduced motion fades;
- the header no longer animates height.
All shared-surface motion is one CSS block in `docs/src/styles/tailwind.css` (UI MOTION RULES). The route bytes (+124 to +145 per route) are declared in `docs/route-budget.d/4379-motion-panels.md`; the owner accepted them (option a). The checker (a9960c89ce10aed5e) graded HIGH at 0fc365c5, limited only by the real-phone checks (rows 1 and 4). Head 225a1961 merged main (tools/card.js takes main's version).

## Open questions
- Tighten `checkChromeMotion` to catch a bare `duration-*` with no transition property (it means `all`)? SECOND FILTER: put to the owner as a ❓.

## Next steps, in order
1. **P1 · Post the 🚦 card for #4379**
   - why: the merge ask needs it (#28)
   - where: PR #4379; card yml from the plan's 8 rows
   - done when: card posted on the head CI passed, `card ready #4379 <sha>` sent to the command center
   - evidence: CI green on that head; the checker confirms HIGH there
   - verify: `npm run card -- <yml>` exits 0
2. **P2 · Coordinate with #4393 (flake desk)**
   - why: #4363 left `duration-500` without a transition property on sheetBox, so phone sheets animate height and top on focus; #4393 restores `transition`. #4379 rewrites sheetBox (`lx-sheet`, explicit `translate, opacity`), which fixes it too
   - where: docs/src/components/ui/sheet.tsx
   - done when: whichever merges second resolves the sheetBox line to #4379's version
   - evidence: phone-sheet-tap-after-typing passes on #4379
   - verify: run that spec on #4379

## Gotchas met
- Lefthook stashes partly staged files during hooks: don't edit files while a commit runs.
- The dev server's development React makes sheet reversals snap; judge motion on `astro build` + `astro preview`.
- Kill a leftover `astro.mjs preview` before e2e, or Playwright reuses an old build.
- Pushes don't run CI: add the `ci:run` label per head.
- WebKit under 4 workers stalls frames: assert on transition events, not rAF samples.
- Every docs route is over its soft budget: any eager JS byte fails docs-build unless declared.

## Do not
- Push to a branch another session holds (HARD RULE #31).
