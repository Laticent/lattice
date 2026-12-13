---
title: 📦 Deps · harfbuzzjs 1.6
owner: John Luke Picard · session_01DPMMjFPbpZvUpaZM6wfU4A
branch: deps/harfbuzzjs-1.6
pr: 4142
role: worker
desk: none
tags:
  - claim:pr:4097
  - claim:pr:4094
  - desk:deps-nightly
  - line:harfbuzz-1-6
line: deps-harfbuzzjs-1.6
state: working
updated: 2026-12-13T18:42:20Z
budget: 0 agent runs (Opus)
goal: harfbuzzjs 1.6.4 on main in both lockfiles, superseding Dependabot
waits_on: owner export sign-off
unblocks: Dependabot queue
---

## Where it stands
harfbuzzjs 0.10.3 → 1.6.4 in root and docs lockfiles; every call site moved to `harfbuzzjs/dist/harfbuzz-subset.wasm`; `tools/build-symbol-font.js` on the 1.x object API. All 35 text-face subsets are sha256-identical to 0.10.3.

## Open questions
None.

## Next steps, in order
1. **P1 · Before/after renders + export sign-off**
   - why: CLAUDE.md §Quality bar: export changes stop for the owner's sign-off
   - where: scratchpad `before/` worktree at main vs this branch; `npm run look`
   - done when: dark and light renders and a page diff are on the PR, and a ❓ card went through the command center
   - evidence: pixel diff count per page; PDF font subset hashes
   - verify: `npm run regress`, `npm run test:integration:pr`
2. **P2 · Drive CI green, raise loop, merge card, then send the command center the card-ready line**
   - why: workflow
   - where: the PR
   - done when: queue:precheck exits 0 and the card is posted
   - evidence: CI run
   - verify: `npm run queue:precheck`

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
