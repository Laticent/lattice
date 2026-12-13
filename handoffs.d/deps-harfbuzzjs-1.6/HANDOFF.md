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
updated: 2026-12-13T18:46:30Z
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
1. **P1 · Export sign-off**
   - why: export changes stop for the owner
   - where: PR #4142
   - done when: renders on the PR, ❓ card sent
   - evidence: byte diff, before vs after
   - verify: npm run regress
2. **P2 · Green, raise, merge card**
   - why: the workflow
   - where: PR #4142
   - done when: queue:precheck exits 0
   - evidence: the CI run
   - verify: npm run queue:precheck

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
