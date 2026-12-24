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
updated: 2026-12-24T23:39:32Z
budget: 5 agent runs (Opus) used of 6, checker + scout + trio
goal: 0 old-name lines outside the allowlist on PR 1
waits_on: none
unblocks: wave-1 slices S1-S6; npm release
---

## Where it stands
Steps 1-4 committed: the codemod (`tools/rename-feybon.mjs` + map, 10 tests), the brand gate in `build:check` (report-only, 5 tests), the brand constant `lib/core/brand.mjs`, and the deleted old-name fence rule (5eb7eedd). The trio reviewed the map: the short-prefix misses and the self-rewrite are fixed (4d342103). The applied tree does not build yet (stamps, icon font, coverage, import order).

## Open questions
- Sent the desk D1-D9 (done-bar, digests, html-player golden, env vars, `latt-`, outside names, npm, open-PR order, backlog mirror). S0 waits on the answers.

## Next steps, in order
1. **P1 · baseline renders + OCR list** on the pre-rename worktree (artifacts)
2. **P2 · apply the desk's D1-D9 answers** to the map and gate
3. **P3 · merge origin/main, one mechanical commit**; build + test green
4. **P4 · push, checkpoint, send the desk `S0 done <sha>`**

## Gotchas met
- Session start: `build-ui-kit.mjs` SIGBUS from a half-installed `docs/node_modules`; `cd docs && npm ci` fixes it (engineering/gotchas/docs-site.md).

## Do not
- Push to a branch another session holds (HARD RULE #31).
