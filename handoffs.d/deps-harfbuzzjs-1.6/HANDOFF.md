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
updated: 2026-12-13T21:37:04Z
budget: 0 agent runs (Opus)
goal: harfbuzzjs 1.6.4 on main in both lockfiles, superseding Dependabot
waits_on: owner export sign-off
unblocks: Dependabot queue
---

## Where it stands
PR #4142 is ready and CI is green on 0783a12. Exports are byte-identical to main (subsets, PDF, PPTX, player). integration:pr, Studio e2e (Chromium, Gecko, WebKit), player-parity and regress all show no change. The export sign-off ❓ is with the command center; the card grader is running.

## Open questions
None.

## Next steps, in order
1. **P1 · Export sign-off**
   - why: export changes stop for the owner
   - where: PR #4142, ❓ card posted
   - done when: the owner answers
   - evidence: renders comment on the PR
   - verify: answers block in this record
2. **P2 · Merge card**
   - why: the workflow
   - where: PR #4142
   - done when: card posted, card-ready sent
   - evidence: the checker's grade
   - verify: npm run queue:precheck

## Gotchas met
- regress drifts 150 entries here against runner goldens; the same 150 drift on main, byte for byte.
- --control does not apply to a dependency bump.

## Do not
- Push to a branch another session holds (HARD RULE #31).
