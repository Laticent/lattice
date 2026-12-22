---
title: ⚡ Nightly recording · video off, trace kept only on failure
owner: John Luke Picard · session_01DPMMjJ2FWfZ6zMcJ5d9Ga9
branch: chore/nightly-recording-on-failure
pr: 4460
role: worker
desk: none
tags:
  - area:infra
  - desk:optimize
  - line:ci-speed
line: ci-speed
state: working
updated: 2026-12-22T00:12:01Z
budget: 1 agent run (Opus checker)
goal: "Nightly: no video, trace only on failure (owner's 15A), measured"
waits_on: none
unblocks: none
---

## Where it stands
Item 1 committed (8ac10a0): E2E_RECORD on|on-failure|off in docs/playwright.config.ts; nightly sets on-failure at workflow level; docs updated. Draft PR #4460 open. Paired CI runs dispatched 2026-12-22 00:05 UTC with the same spec list (every spec file of legs 1 and 6 of 12): before = run 50931531434 on main, after = run 50931543205 on probe/nightly-recording-planted (this branch + docs/e2e/zz-planted-recording.spec.ts, which lands in leg 6). Checker reviewed plan + diff; findings fixed in 1c72c45.

## Open questions
None.

## Next steps, in order
1. **P1 · Read the paired runs**
   - why: HARD RULES #19/#23 evidence for the PR body
   - where: runs 50931531434 (before) and 50931543205 (after)
   - check: leg 1 and 6 run-step times; after's leg 6 artifact has the planted trace.zip, no video
   - done when: numbers in the PR body Performance section
   - evidence: run URLs and artifact listing
   - verify: gh api repos/Laticent/lattice/actions/runs/<id>/jobs
2. **P2 · Checker findings, card**
   - why: #28
   - where: PR #4460
   - done when: card on the PR; command center told
   - evidence: card on PR
   - verify: npm run queue:precheck
3. **P3 · Delete probe/nightly-recording-planted** once the evidence is recorded.

## Gotchas met
- A probe branch that edits the workflow and pushes with --no-verify is refused; use the nightly's `spec:` dispatch input instead.

## Do not
- Push to a branch another session holds (HARD RULE #31).
