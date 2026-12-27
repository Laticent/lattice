---
title: ⚡ Perf 10 · opening anything in the Studio never freezes the page
owner: John Luke Picard · session_01DPMMjFFe5itXRo2VagPzfm
branch: fix/studio-open-freezes
pr: 4605
role: worker
desk: none
tags:
  - pr:4605
line: fix-studio-open-freezes
state: working
checkpoint: 25% (picard)
updated: 2026-12-27T20:17:59Z
budget: 1 agent run (one checker, reused)
goal: No Studio surface blocks the page for over 100 ms when opened (4x CPU slowdown), or the PR says which one does and why
waits_on: "#4612 (Perf 1, prepared sheets) and #4597 (Perf 8, slide camera) for three first opens; #4609 (Perf 6) lands before this"
unblocks: none
---

## Where it stands
The code is written, pushed and unit-tested, and one checker has read the diff; its four findings are fixed. The causes, the
fixes and what is left are in `engineering/decisions/2026-12-27-studio-open-freezes.md`. The full timing run is going. The
browser suites have not run on this code: CI skips them on a draft.

## Open questions
None.

## Next steps, in order
1. **P1 · Measure base against branch**
   - why: the PR has no final numbers
   - where: `docs/scripts/open-bench.mjs`
   - done when: 3 alternated rounds, desktop and phone, three decks, both tiers, both editors
   - evidence: the tables in the PR body
   - verify: serve both builds with `npm run preview:h2` and run the script with `ARMS=`
2. **P1 · Run the browser suites**
   - why: a draft's CI skips them
   - where: `docs/e2e`: Present, map, sheets, panes, search, toasts, select, plus the WebKit and Gecko projects
   - done when: green, or each failure shown to fail on main too
   - evidence: the run's summary in the PR body
   - verify: `npm run build:e2e`, then `E2E_PREBUILT=1 npx playwright test <specs> --trace off`
3. **P2 · Fill in the PR body, then the checker's grade**
   - why: the proof plan's rows need their evidence
   - where: PR #4605
   - done when: every row has an artifact or says UNVERIFIED
   - evidence: the card
   - verify: `npm run queue:precheck`
4. **P2 · Rebase after #4609**
   - why: both change `StudioShell.tsx`
   - where: the fix functions (`refine` to `applyAll`)
   - done when: their plain functions are kept, without `useCallback`, and our one-line edits sit inside them
   - evidence: `open-gate.test.tsx` and their memory test are green
   - verify: `cd docs && npx vitest run src/components/studio`

## Gotchas met
- A headless browser can get the `lite` device tier: the bench now asks for one and prints it.
- Never time while a build, a push hook or a test runs on the same machine.

## Do not
- Push to a branch another session holds (HARD RULE #31).
- Edit `lib/core/slide-camera.mjs` (Perf 8) or the sheet code in `lib/engine` (Perf 1).
- Merge or mark ready before 1.0.0 is out and the owner says so.
