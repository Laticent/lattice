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
updated: 2026-12-25T00:44:51Z
budget: 5 agent runs (Opus) used of 6, checker + scout + trio
goal: 0 old-name lines outside the allowlist on PR 1
waits_on: none
unblocks: wave-1 slices S1-S6; npm release
---

## Where it stands
Steps 1-5 done: codemod + map, report-only gate, brand constant, old fence rule deleted, 716 baseline PDFs (manifest sha256 ddd211bd) and the OCR list. The trio's fixes (4d342103) and the desk's D5-D8 (b8826279: double-t prefix, camelCase globals, npx scoped, reasoned allowlist, one branch command) are in. origin/main merged at 3c1883e0.

## Open questions
- None for the owner. The apply waits for the desk's word that #4524 has merged.

## Next steps, in order
1. **P1 · merge main after #4524**, then the whole-tree apply (`--apply`)
2. **P2 · regenerate in the same commit**: role-card stamps, icon font, coverage, biome import order, every deterministic `*.generated.*`, the html-player golden, consent and lens digests
3. **P3 · build, lint, `npm test` green**; second apply changes 0 bytes
4. **P4 · push, checkpoint, send the desk `S0 done <sha>`**; sign with `FEYBON_ACTOR="$LATTICE_ACTOR"` after the apply

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
