---
title: ⚡ Perf 5 · split the export's longest freeze
owner: John Luke Picard · session_01DPMMjH3E2XiYH4yUVHXyXo
branch: perf/deck-text-memos
pr: 4714
role: worker
desk: none
tags:
  - pr:4714
line: perf-deck-text-memos
state: working
updated: 2026-12-28T18:25:48Z
budget: 1 agent run (Opus)
goal: typing on a photo slide no longer keeps old versions of the deck in memory (#4687, rows 2 and 3)
waits_on: none
unblocks: none
---

## Where it stands
Both fixes are committed at a881fc87 and the full unit suite is green. `deckStyleCss` (lib/export/author-css.js) remembers a flat copy of the front matter and the panes' classes, not the deck and its html. The slide rail (SlideRail.tsx, slide-memo.ts) keeps labels for the slides on show only. The tests count whole decks still held: 8.0 and 30.0 without the fixes, under 2 with them. The style lookup takes 2 ms a key instead of 18 on a 24 MB deck with a large `style:`.

## Open questions
None.

## Next steps, in order
1. **P1 · Compare files with main**
   - why: exported bytes must not change
   - where: perf/deck-text-memos against its merge base
   - done when: PDF, images, PowerPoint and webpage match on the gallery, `examples/adaptive-image.md` and a deck with `style:` and panes, in Chromium; PDF in WebKit; the command line's PDF and PNGs
   - evidence: the hashes, in the PR body
   - verify: build both with `npm run build:e2e` in docs/, serve with docs/scripts/serve-h2.mjs, export with the page clock fixed
2. **P2 · Measure memory in Chromium, then WebKit**
   - why: the unit tests count two memos; the page has other holders
   - where: photo deck and light deck, 90 letters, 3 runs a side, builds alternated
   - done when: a before and after table is in the PR body
   - evidence: raw numbers in the PR body
   - verify: the two scripts in the checkpoint comment on #4687
3. **P3 · Typing speed, grade and card**
   - why: the change must not slow typing, and a merge ask needs a graded card
   - where: the PR
   - done when: a checker has graded it and the 🚦 card is posted
   - evidence: typing times beside main
   - verify: `npm run bench`, then the checker

## Gotchas met
- A worktree without built files fails hundreds of unit tests in the commit hook. Build first, or work in the main checkout.
- `Buffer#toString` puts a large string outside the JavaScript heap, so a heap-counting test built on it can never fail.
- The engine keeps the last text a regular expression read, so one deck stays reachable whatever a memo does.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Start #4687 row 1 (`deckContextKey`) before #4612 has merged: it changes the same file.
