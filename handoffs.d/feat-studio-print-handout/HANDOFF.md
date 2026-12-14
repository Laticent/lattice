---
title: 🖥️ Studio Desktop Release Desk
owner: John Luke Picard · session_01DPMMjJ97mSSaeVUXV6uF2R
branch: feat/studio-print-handout
pr: 4180
role: worker
desk: none
tags: []
line: desktop-release
state: working
checkpoint: 25% (picard)
updated: 2026-12-14T04:47:11Z
budget: 0 agent runs (Opus)
goal: the printed handout prints @handout only, on portrait pages
waits_on: owner export sign-off (dark and light renders)
unblocks: none
---

## Where it stands
Committed 9621cfc and pushed; renders posted (artifact 8vSC6wxiqiQXviZKdXy5Rt, PR comment 7685490009); draft PR #4180 open with ci:run. The drawer and the export read @handout only; portrait Letter by default; text flows onto continued pages; "Include handout notes" export switch, ON by default (owner, 2026-12-14). Route budget declared (studio +15, playground +14). 12-case print matrix from the real Linux app: https://claude.ai/artifact/YPLA1sot9iaJ6w8sTNJkNq#matrix.

## Open questions
- Owner has not signed off the #4180 renders ("Not yet", no reason given).
- Unanswered: fix the weak 2-up landscape / 4-up portrait layouts in #4180 or separately; landscape handout notes beside the slide or below in a narrower column.

## Owner answers (2026-12-14)
- Include handout notes: default ON.
- Order: #4138, then #4180, then a new PR for 2-up and 4-up WITH handout notes, both orientations, with renders.

## Next steps, in order
1. **P1 · Layout kernel for the signed-off handout design**
   - why: the owner signed off https://claude.ai/artifact/684Hu7jHtELvgHZKkqC2ST (2026-12-14): 1-up portrait and landscape in #4180; 2-up/4-up next PR (4-up portrait only; long 2-up landscape notes get their own continued page)
   - where: docs/src/components/studio/export/handout-layout.mjs (pure, pt units); spec = scratchpad pd/gen.mjs + pd/run.cjs geometry
   - done when: grid, line breaking (no one-word last line), flow (>=2 lines each side, sheet ends on a full line, continued pages in order) pass unit tests
   - evidence: test/unit/tools/handout-layout.test.js
   - verify: node --test
2. **P2 · pdf-lib writer**: build the vector deck PDF (buildPdfBlobShared), embedPdf its pages onto handout sheets, draw running head, labels, titles, notes, rules with subset fonts (font-subset-pool subsetFace).
3. **P3 · Fonts and tokens from the deck**: --font-body/--font-display/--font-label faces and the light-mode --text-body/--text-heading/--text-muted/--border/--accent of the deck's theme.
4. **P4 · Drawer preview matches the geometry**; renders dark + light of examples/print-handout.md from the real export; card; `card ready`.
5. **P5 · After #4173 lands**: merge main in (watchdog false kill on export-media-addresses).

## Gotchas met
- jsPDF text can't be spied in tests: inflate the PDF content streams with node:zlib instead.
- test/unit/trama/route-worker.test.js flaked once in the hook; reported as a 🧱, not ours.

## Do not
- Push to a branch another session holds (HARD RULE #31).
