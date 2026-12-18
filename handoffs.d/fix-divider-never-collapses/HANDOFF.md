---
title: "〰️ Fix: Compose holds its place when the pane width changes"
owner: James Tiberius Kirk · session_015KSkL6PsJQiLb3wK6vaYj1
branch: fix/divider-never-collapses
pr: 4308
role: worker
desk: none
tags: []
line: fix-divider-never-collapses
state: working
checkpoint: 25% (kirk)
updated: 2026-12-18T15:03:31Z
budget: "5 agent runs (Opus): 2 checkers on #4305, 3 on #4308"
goal: the editor|preview panes collapse only when someone asks (owner, events 254d061b and 7e616e56); a drag, the arrow keys, a narrower window and a restored share clamp at the minimum
waits_on: none
unblocks: none
---

## Where it stands
#4308 at 874b17e: CI green, every check concluded. A pane is collapsible only while it is collapsed or once asked
(`canCollapse` in docs/src/components/ui/use-resizable-split.ts, `ResizableSplitPanel` in ui/resizable.tsx). Evidence for
874b17e: the guard spec 24/24, repeat x10 240/240, load x4 120/120, related specs at 2 workers 203/203. The failing arm
on main's split files (committed spec) is 23 of 26 red; the Enter case, with the Enter grant removed, is red x3; the
rail case is red x3 on 9487d73. Windows Firefox (Devices Desk run 50303235980, on 52861e9) passes.
The checker's regrade of 9487d73 was MEDIUM on the rail freeze, which 874b17e fixes; a regrade of 874b17e is next.

## Open questions
None.

## Next steps, in order
1. **P1 · Regrade #4308 at 874b17e and post the 🚦 card**
   - why: the merge ask needs a card graded on the head (#28)
   - where: PR #4308; fix the body's two unsupported claims (no re-render measurement; the arm ran on the committed spec only now)
   - done when: the card is on the PR and the command center has `card ready #4308 <sha>`
   - evidence: the logs named above (scratchpad a4-*.log, arm-rail-9487.log)
   - verify: the same checker (it reviewed 8dd3b77 and 9487d73)
2. **P2 · #4305: merge main into fix/compose-width-anchor**
   - why: main's #4296 added a gotcha where #4305 added one (browser-engine.md); the PR is un-mergeable
   - where: fix/compose-width-anchor; keep both sections
   - done when: pushed, ci:run green, the card re-posted on the new head

## Gotchas met
- Toggling a panel's `collapsible` re-registers it and the library re-lays the group out from a stale stored layout
  (a docked Chat 320 -> 280): setCollapsible restores the layout in the same task.
- The same re-registration mid-drag loses the library's drag (the rail drag froze at 300): flips wait for the drag's end.
- A git worktree cannot run this repo's commit hooks: they read root dist/ files only a full build makes.

## Do not
- Push to a branch another session holds (HARD RULE #31).
