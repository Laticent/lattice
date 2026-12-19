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
state: handed off
reason: usage
checkpoint: 90% (kirk)
updated: 2026-12-19T15:33:21Z
budget: 2 agent runs (Opus)
goal: motion PR 2 merged with its 🚦 card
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
None. Owner decided "2. yes" (event 5a7da1b4): tighten checkChromeMotion to catch a bare duration-*.

## Next steps, in order
1. **P1 · Resolve the sheet.tsx conflict with #4328**
   - why: main changed sheetBox; #4379 rewrote it
   - where: docs/src/components/ui/sheet.tsx
   - done when: lx-sheet kept, toast-reach padding kept
   - evidence: PR comment 7868959922 says what to keep
   - verify: sheet and toast specs pass
2. **P2 · Share the sheet specs' translate helper**
   - why: lint's tests duplicatedLines +1
   - where: docs/e2e/sheet-reversal and sheet-swipe specs
   - done when: npm run lint's quality check passes
   - evidence: the quality report row unchanged
   - verify: CI lint green
3. **P3 · Gate: catch a bare duration-* (owner: 2. yes)**
   - why: that gap let #4363's regression through
   - where: tools/check-chrome-motion.js
   - done when: rule, failing arm, budget for hits
   - evidence: unit test fails without the rule
   - verify: node --test the gate test
4. **P4 · Card and card ready for #4379**
   - why: the merge ask needs it (#28)
   - where: PR #4379
   - done when: card on the green head; card ready sent
   - evidence: checker confirms HIGH on that head
   - verify: npm run card exits 0

## Gotchas met
- Lefthook stashes partly staged files during hooks: don't edit files while a commit runs.
- The dev server's development React makes sheet reversals snap; judge motion on `astro build` + `astro preview`.
- Kill a leftover `astro.mjs preview` before e2e, or Playwright reuses an old build.
- Pushes don't run CI: add the `ci:run` label per head.
- WebKit under 4 workers stalls frames: assert on transition events, not rAF samples.
- Every docs route is over its soft budget: any eager JS byte fails docs-build unless declared.

## Do not
- Push to a branch another session holds (HARD RULE #31).
