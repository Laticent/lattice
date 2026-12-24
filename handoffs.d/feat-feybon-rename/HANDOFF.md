---
title: 🏷️ Feybon rename · session A (S0, S7)
owner: John Luke Picard · session_01DPMMjJUZYjsuhoGiAXj7sJ
branch: feat/feybon-rename
pr: 4534
role: worker
desk: none
tags:
  - line:feybon-rename
line: feat-feybon-rename
state: working
updated: 2026-12-24T22:13:05Z
budget: 1 agent run (Opus), the proof-plan checker
goal: 0 old-name lines outside the allowlist on PR 1
waits_on: none
unblocks: wave-1 slices S1-S6; npm release
---

## Where it stands
Steps 1-3 committed: the codemod (`tools/rename-feybon.mjs` + map, 9 tests), the brand gate in `build:check` (report-only, 5 tests), and the brand constant `lib/core/brand.mjs` (5 tests; board-update renders byte-identical before and after). `tools/rename-feybon-baseline.mjs` renders the 715 producible goldens into a folder outside the tree. A pre-rename worktree sits at the scratchpad's `base-tree` (3895f381).

## Open questions
- Asked the desk: rename the two CHANGELOG.md files under a one-time #10 exception (recommended), or allowlist them? Where should the baseline live (recommended: S7 re-renders it from 3895f381)?
- For the desk before S7: `tools/check-no-pdf-in-pr.mjs` refuses PR changes to committed PDFs.

## Next steps, in order
1. **P1 · delete `latticeplot-fence`** and its tests/fixtures/docs
2. **P2 · baseline renders + OCR list** on the pre-rename tree (artifacts)
3. **P3 · trio review, then one mechanical commit**; second run 0 bytes
4. **P4 · push, checkpoint, send the desk `S0 done <sha>`**

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
