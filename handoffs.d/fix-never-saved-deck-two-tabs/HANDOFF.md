---
title: Two tabs on a never-saved deck (#4603)
owner: John Luke Picard · session_01DPMMjFmLmvR4Q36jkNiZdH
branch: fix/never-saved-deck-two-tabs
pr: none yet
role: worker
desk: none
tags: []
line: fix-never-saved-deck-two-tabs
state: working
updated: 2026-12-27T19:43:45Z
budget: 1 agent runs (Opus)
goal: two tabs on a built-in deck nothing has saved keep what each typed (#4603)
waits_on: none
unblocks: none
---

## Where it stands
Fix, unit tests and browser tests are committed. The tests are red on main in Chromium, Firefox and Linux WebKit. The fixed build has not been run in a browser yet.

## Open questions
None.

## Next steps, in order
1. **P1 · Run the browser tests on the fixed build**
   - why: the fix is proven in unit tests only
   - where: docs/e2e/typed-text-invariant.spec.ts, docs/e2e/deck-vault.spec.ts
   - done when: both specs pass on desktop, gecko and webkit-phone
   - evidence: the Playwright list output
   - verify: cd docs && npm run build:e2e, then E2E_PREBUILT=1 npx playwright test deck-vault typed-text-invariant

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
