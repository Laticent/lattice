---
title: 🎬 Refactor
owner: John Luke Picard · session_01DPMMjJQUyedfF5toBM9rpZ
branch: refactor/present-lifecycle
pr: 4458
role: worker
desk: none
tags: []
line: refactor-present-lifecycle
state: working
updated: 2026-12-21T20:48:16Z
budget: 2 of 4 agent runs (Opus), the plan checker and the code checker
goal: move Present's place lifecycle (open, close, reopen) out of PresentOverlay.tsx with no change in behavior (#4277 rank 3), then profile PDF export (rank 4)
waits_on: none
unblocks: none
---

## Where it stands
Commit 09c28e4a: `present/use-present-place.ts` holds the place state and the open transition; PresentOverlay calls it where the block stood. Unit tests 12/12, 14 failing arms red, 10/10 repeat, 5/5 under load. Browser: the new `present-lifecycle.spec.ts` passes on desktop (4), gecko (4), webkit-tablet (4), webkit-phone (1); the existing Present specs pass on desktop (45 passed, 2 skipped). Draft PR #4458 carries the reviewed proof plan. Code checker running.

## Open questions
None.

## Next steps, in order
1. **P1 · Finish task 1's evidence and card**
   - why: the owner merges on a 🚦 card graded by the checker
   - where: PR #4458
   - done when: card posted, `card ready #4458 <sha>` sent
   - evidence: claim 3b and 4 browser runs (filo-live, every-view-live, @parity touch projects), browser failing arm for the new spec, `npm run check:route-budget` in docs, lint, build:check
   - verify: `npm run queue:precheck` exits 0
2. **P2 · Task 2 after #4440 merges: profile vector PDF export**
   - why: rank 4 of the #4277 plan
   - where: a note under engineering/decisions/, starting from followups.d/2988-p2-pdf-writer-dominates-export.md
   - done when: numbers for small and large decks, cold and warm, split into capture, composition and writing, plus a part-2 plan
   - evidence: the profile runs on this repo's `npm run build`
   - verify: the note's commands reproduce its numbers

## Gotchas met
- A `biome.jsonc` change makes the pre-commit hook run the full unit suite (19 minutes). Commit in the background with the log captured.
- On a phone viewport the source editor is hidden: write the deck at 1440 wide, then return to the phone size.

## Do not
- Push to a branch another session holds (HARD RULE #31).
