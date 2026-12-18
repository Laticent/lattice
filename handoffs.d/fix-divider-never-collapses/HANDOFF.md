---
title: 〰️ Panes collapse only on request
owner: James Tiberius Kirk · session_015KSkL6PsJQiLb3wK6vaYj1
branch: fix/divider-never-collapses
pr: 4308
role: worker
desk: none
tags: []
line: split-collapse
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T16:25:17Z
budget: "5 agent runs (Opus): 2 checkers on #4305, 3 on #4308"
goal: a pane collapses only when asked
waits_on: none
unblocks: none
---

## Where it stands
#4308 at 5f53998. A pane is collapsible only while it is collapsed or once asked. A pane opened under a drag stays
collapsible until the drag ends: `onLayoutChanged`, a `pointercancel` (the library ignores it), or the next press.
The checker regraded 874b17e MEDIUM on the cancelled touch rail drag, which 5f53998 fixes (touchCancel case: red on
874b17e x3, green now; spec 27/27). On 5f53998: repeat x10 269/270 (one Firefox process exit, a headless SWGL compositor fault in the in-window flick, not reproduced in 80 targeted runs; sent to the flake desk; a Firefox skip was tried in 5a1c112 and reverted in dccab46 because it did not touch the crash site), load x4 135/135, related 101 passed. The checker regraded c4cf904 as HIGH (limited by Evidence, ceiling device: iPad). The route budget note declares +500 on both routes: the lazy-panel chunk grows 494 and the route total drifts with main (+451, then +482). Firefox exit log excerpt: https://github.com/Laticent/lattice/pull/4308#issuecomment-7846947710 (Flake Desk owns it). Next: post the card once CI is green.

## Open questions
None.

## Next steps, in order
1. **P1 · Regrade #4308 at 874b17e and post the 🚦 card**
   - why: the merge ask needs a card graded on the head (#28)
   - where: PR #4308 and its body's two claims
   - done when: the card is on the PR
   - evidence: the logs named above (scratchpad a4-*.log, arm-rail-9487.log)
   - verify: the same checker (it reviewed 8dd3b77 and 9487d73)
2. **P2 · #4305: merge main into fix/compose-width-anchor**
   - why: a gotcha conflict with main (#4296)
   - where: fix/compose-width-anchor; keep both sections
   - done when: pushed, ci:run green, the card re-posted on the new head

## Gotchas met
- Toggling a panel's `collapsible` re-registers it and the library re-lays the group out from a stale stored layout
  (a docked Chat 320 -> 280): setCollapsible restores the layout in the same task.
- The same re-registration mid-drag loses the library's drag (the rail drag froze at 300): flips wait for the drag's end.
- A git worktree cannot run this repo's commit hooks: they read root dist/ files only a full build makes.

## Do not
- Push to a branch another session holds (HARD RULE #31).
