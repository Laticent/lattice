---
title: Guide addressing
owner: James Tiberius Kirk · session_015KSkL6oqw52NPR7LyDdemd
branch: docs/guide-addressing-design
pr: 4324
role: worker
desk: none
tags:
  - line:guide-addressing
  - plan:pr-4324
line: guide-addressing
state: working
checkpoint: 50% (kirk)
updated: 2026-12-18T22:58:35Z
budget: 8 agent runs (Opus) for the line, 1 spent (checker on P1+P2)
goal: The Guide names its marks by declaration, not inference.
waits_on: none
unblocks: none
---

## Where it stands
PR 1 of the guide-addressing line (#4324) carries P1 to P3, one commit each, on top of a merge of
main for #4303:
- a70972c: S1, the declared-unit contract (`guideUnits` in kpi, agenda and divider; the Guide stamps
  and encloses units; a census test; the export proportion test fails a ring that cuts a unit).
- 4e8b556: P2, the bullet's mark is centered on the dot the engine paints (0.78 em, measured in
  Chromium, WebKit and Firefox; `test/integration/export-nightly/guide-dot.test.js`).
- fc8f007: P3, the two ranking survivors are killed; the battery reports 120/120 killed.
The proof plan: https://github.com/Laticent/lattice/pull/4324#issuecomment-7853465156.
The owner's renders (before and after, light and dark): https://claude.ai/artifact/D168fn97SFqFsZ2ZsqML63.
One checker ran; all ten findings were fixed before the commits.

## Open questions
- The bullet's ripple, now on the dot, still meets the first letter at its fullest. Clearing it means
  a smaller ripple, the owner's call (followups.d/4303-p3-guide-ink-room-edges.md, item 4).

## Next steps, in order
1. Take #4324 out of draft, drive CI green, run the raise loop, post the 🚦 card, send the command
   center `card ready #4324 <sha>`.
2. Then S3 (addresses) on a new branch and PR, per the plan.

## Gotchas met
- A killed `npm run lint`/`npm test` leaves `_lint-teeth-probe-<id>.*` files that break `npm run
  build`. Delete exactly the files with that id.
- `npm run checkpoint -- --help` runs a checkpoint (commit, push); it has no help flag.
- `docs/e2e/present-guide-handles.spec.ts` fails on the branch base too (no ink on `.person-name`);
  reported to the command center as a 🧱 line, not this line's.
- puppeteer measures a screenshot clip from the document's top, Playwright from the viewport's.
- The pre-commit hook takes about 11 minutes; the pre-push hook requires a fresh handoff.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Merge: the owner merges (#7).
