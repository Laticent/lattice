---
title: 🧪 studio-instant-shell:358 reads the slide box at 40 px
owner: John Luke Picard · session_01DPMMjJNSSrfMrndQNFKYAr
branch: fix/studio-preview-first-measure
pr: 4608
role: worker
desk: none
tags:
  - claim:test:studio-instant-shell-358
  - flaky-test
  - origin:desk-flaky
line: fix-studio-preview-first-measure
state: working
updated: 2026-12-27T18:39:14Z
budget: 2 agent runs (Opus)
goal: the Studio slide box lays out at its settled width the first time, so studio-instant-shell.spec.ts:358 cannot read 40 px
waits_on: none
unblocks: none
---

## Where it stands
Fix committed and pushed (27c216e8): StudioShell `previewHolderRef` subtracts padding in the sync measure and commits the first ResizeObserver size under flushSync. The test asserts committed widths are [settled]. #34 evidence is in the PR body (failing arm 20/20 red, 20/20 green alone and under load). Draft PR #4608 is open; a checker is reviewing the code.

## Open questions
None.

## Next steps, in order
1. **P1 · checker review, CI green, card**
   - why: #28: the merge ask needs a graded card on the PR
   - where: PR #4608
   - done when: the 🚦 card is on the PR and the flake desk has `card ready #4608 <sha>`
   - evidence: the checker's review and grade; CI checks
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
- The reported red does not reproduce on this 4-core sandbox (0/20, even with CPU saturated): the observer always lands before the test reads. The committed-widths assertion is the deterministic arm.
- Global `playwright` in the scratchpad lacks the WebKit build; require `docs/node_modules/@playwright/test` for WebKit/Gecko probes.

## Do not
- Push to a branch another session holds (HARD RULE #31).
