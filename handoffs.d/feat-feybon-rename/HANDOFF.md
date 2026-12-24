---
title: 🏷️ Feybon rename · session A (S0, S7)
owner: John Luke Picard · session_01DPMMjJUZYjsuhoGiAXj7sJ
branch: feat/feybon-rename
pr: none yet
role: worker
desk: none
tags:
  - line:feybon-rename
line: feat-feybon-rename
state: working
updated: 2026-12-24T20:57:56Z
budget: 1 agent run (Opus), the proof-plan checker
goal: 0 old-name lines outside the allowlist on PR 1
waits_on: none
unblocks: wave-1 slices S1-S6; npm release
---

## Where it stands
Proof plan written and reviewed (checker, low effort). The build blocker is fixed: a half-installed `docs/node_modules` was repaired with `cd docs && npm ci`. No code yet.

## Open questions
None.

## Next steps, in order
1. **P1 · codemod `tools/rename-feybon.mjs` + map** (generalize `tools/rename-vocabulary.mjs`: allowlist, case map, path-regex moves, `--paths`, `--diff`, text detection)
   - done when: unit tests (lat boundary, allowlist, idempotence, --diff) green; no old-name literal in the tool
2. **P2 · no-old-name gate** in `build:check`, report-only, failing arm
3. **P3 · brand constant** + positive test
4. **P4 · delete `latticeplot-fence`** and its tests/fixtures/docs
5. **P5 · baseline renders + OCR list** on the pre-rename tree (artifacts)
6. **P6 · trio review, then one mechanical commit**; second run 0 bytes
7. **P7 · push, checkpoint, send the desk `S0 done <sha>`**

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
