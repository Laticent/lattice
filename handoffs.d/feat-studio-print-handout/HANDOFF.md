---
title: 🖥️ Studio Desktop Release Desk
owner: John Luke Picard · session_01DPMMjJ97mSSaeVUXV6uF2R
branch: feat/studio-print-handout
pr: 4180
role: worker
desk: none
tags: []
line: feat-studio-print-handout
state: working
updated: 2026-12-14T02:27:00Z
budget: 0 agent runs (Opus)
goal: the printed handout prints @handout and only @handout, flowing on portrait pages
waits_on: owner export sign-off (dark and light renders)
unblocks: none
---

## Where it stands
Committed 9621cfc and pushed; renders posted (artifact 8vSC6wxiqiQXviZKdXy5Rt, PR comment 7685490009); draft PR #4180 open with ci:run. The drawer and the export read @handout only; portrait Letter by default; text flows onto continued pages; "Include handout notes" export switch, off by default.

## Open questions
None.

## Next steps, in order
1. **P1 · Card**
   - why: the merge ask needs a graded card on the current head (#28)
   - where: npm run card, a checker grades
   - done when: card posted on #4180 and `card ready #4180 <sha>` sent
   - evidence: the PR comment
   - verify: npm run queue:precheck exits 0

## Gotchas met
- jsPDF text can't be spied in tests: inflate the PDF content streams with node:zlib instead.
- test/unit/trama/route-worker.test.js flaked once in the hook; reported as a 🧱, not ours.

## Do not
- Push to a branch another session holds (HARD RULE #31).
