---
title: 🗄️ Storage C2
owner: James Tiberius Kirk · session_015KSkL76NcH6yw1CCuNi72H
branch: claude/open-deck-per-tab
pr: 4344
role: worker
desk: none
tags:
  - storage
line: open-deck-per-tab
state: working
updated: 2026-12-19T02:10:30Z
budget: 1 agent run (Opus), one checker for code review and grade
goal: each Studio tab keeps its own open deck, so a switch in one tab cannot erase another tab's save
waits_on: none (reports to the 🗄️ Storage Desk, session_015KSkL6hnZ7mxGrfVp9WgXg)
unblocks: the 3-tab data-loss fix
---

## Where it stands
- #4344 is ready (no longer a draft). CI is green at eddc6a8.
- eddc6a8 fixed three red CI jobs: tests leaked the tab's deck through sessionStorage, `paintSavedSlide` complexity, and the route budget note.
- #34 on the spec, 3 engines, retries 0: 75/75 idle (4990e27), 75/75 under load at 4 workers plus 4 CPU burners (eddc6a8).
- Red arm on main's product code with the current spec: arms 1 and 5 red on all 3 engines, the rest green.
- Regressions, 16 specs on 5 projects: 164 passed, 1 skipped, 4 failed, all `undo-switch-race` (#4318), which seeded the shared key and kept the tab's own deck. Seed fixed here.
- Checker graded HIGH, limited by Evidence: the pre-paint shell was not asserted in a browser. Raised: arm 5 now asserts `data-ssr-title`; failing arm with only the `studio.astro` hunk reverted ("Deck S" on 3 engines); 75/75 idle, 75/75 under load. Its two non-blockers fixed: a deleted open deck no longer falls back to the boot deck (unit case with a failing arm), and StudioShell.test resets the store's tab state.
- Checker re-graded VERY HIGH on f7f90ae; its three non-blockers (clear-all, a reset in every unit test, a paint test) are fixed in the next commit.
- `undo-switch-race` then fails at line 84 about 1 in 3 at 4 workers on main's code too (11/30 main, 9/30 branch, 5/30 after the delete fix): pre-existing, sent to the desk as a 🧱 line.

## Open questions
None.

## Next steps, in order
1. **P2 · 1 grader, card, card ready**
   - why: the merge ask needs the card
   - where: engineering/workflow/pre-merge-card.md
   - done when: card posted, desk told "card ready #4344 <sha>"
   - evidence: the card comment
   - verify: `npm run card -- --check`

## Gotchas met
- A draft PR builds nothing even with `ci:run`: mark it ready (`npm run pr:ready`).
- The docs vitest setup cleared only localStorage; sessionStorage now clears too.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge or arm auto-merge.
