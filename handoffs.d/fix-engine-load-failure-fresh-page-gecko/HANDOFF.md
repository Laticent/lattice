---
title: 🧪 preview-engine-load-failure:160 [gecko] engine not loaded
owner: John Luke Picard · session_01DPMMjG1SqLxPRDbX2GSnLY
branch: fix/engine-load-failure-fresh-page-gecko
pr: none yet
role: worker
desk: none
tags:
  - claim:test:preview-engine-load-failure-160
  - flaky-test
  - origin:desk-flaky
line: fix-engine-load-failure-fresh-page-gecko
state: working
updated: 2026-12-28T08:37:09Z
budget: 0 agent runs (Opus)
goal: make docs/e2e/preview-engine-load-failure.spec.ts pass on the code alone in Gecko at 8 workers on 4 cores (#32–#34)
waits_on: none
unblocks: none
---

## Where it stands
Cause named from traces (see the commit message): the first tab, left open, recovers the engine in the same Firefox
content process and starves the new tab (line 160). Under traced load, three cold-boot waits brush the 15 s default and
the three-boot tests brush the 60 s test default. Fix committed in d998052b (test only). Measurements:
/tmp/claude-0/s/113656015776/scratchpad (meas2-*.log, ab-*.log); final green rounds running.

## Open questions
None.

## Next steps, in order
1. **P1 · #34 evidence and card**
   - why: HARD RULE #34 requires a failing arm, a repeat green and a green under load
   - where: docs/e2e/preview-engine-load-failure.spec.ts
   - done when: 108 traced Gecko runs at 8 workers are green, a product mutation fails each test, and the other tagged projects are green under load
   - evidence: run logs on the PR body
   - verify: cd docs && E2E_RECORD=on-failure npx playwright test e2e/preview-engine-load-failure.spec.ts --project=gecko --workers=8 --repeat-each=12 --retries=0

## Gotchas met
- E2E_RECORD=on-failure records every test, so Gecko runs much slower than with off; size deadlines under it.
- One Firefox SIGSEGV seen in 108 runs (browser crash, not this spec): reported to the flake desk.

## Do not
- Push to a branch another session holds (HARD RULE #31).
