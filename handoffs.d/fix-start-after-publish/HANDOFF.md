---
title: 🚀 Stuck after a publish, offline backup, iPad failures (#4651,
owner: James Tiberius Kirk · session_015KSkL87vf7NBUuWPJHAHgC
branch: fix/start-after-publish
pr: 4754
role: worker
desk: none
tags: []
line: fix-start-after-publish
state: working
updated: 2026-12-29T04:15:47Z
budget: 1 agent run (Opus)
goal: the Studio starts by itself when it is opened in the seconds after a publish (#4651)
waits_on: none
unblocks: the 1.0.0 gate (#3449)
---

## Where it stands
The fix, its unit tests and a browser spec are committed (901cb09f3). The spec passed in Chromium, Firefox and WebKit on the e2e build, case by case; the last test edit has not had one complete run.

## Open questions
None.

## Next steps, in order
1. **P1 · Run the start cases on the production build**
   - why: only that build has the preload links and the security policy
   - where: `docs/e2e/studio-start-after-publish.spec.ts` against `cd docs && npm run build`
   - done when: the spec passes in three browsers on that build
   - evidence: the run's output on the PR
   - verify: `E2E_PREBUILT=1 npx playwright test e2e/studio-start-after-publish.spec.ts --trace off`
2. **P1 · Card**
   - why: the owner merges from the card
   - where: PR 4754
   - done when: the checker has reviewed the diff and graded, CI is green, the Simulator row is settled with the command center
   - evidence: the card on the PR
   - verify: `npm run queue:precheck` exits 0

## Gotchas met
WebKit private browsing keeps no script between pages, so the kept-copy claim is tested with an on-disk profile.

## Do not
- Push to a branch another session holds (HARD RULE #31).
