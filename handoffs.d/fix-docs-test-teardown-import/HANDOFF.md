---
title: 🧪 Flake · docs-test teardown import (coach-core)
owner: John Luke Picard · session_01DPMMjFaUBAjNe9Ha3ML1ev
branch: fix/docs-test-teardown-import
pr: none yet
role: worker
desk: none
tags:
  - area:tests
  - flaky-test
  - desk:flaky
line: fix-docs-test-teardown-import
state: working
updated: 2026-12-14T00:32:22Z
budget: 0 agent runs (Opus)
goal: docs-test never fails on an EnvironmentTeardownError from the Coach's lazy import after the catalog-gate test
waits_on: none
unblocks: every PR in the merge queue (docs-test ejected
---

## Where it stands
- Root cause: opening the first-slide gate starts the Coach's first assessment 400 ms later (StudioShell's assessment
  effect: a lazy import of coach-core and the lint core). studio.catalog-after-first-slide.test.tsx ended before it
  landed; on a loaded runner a module fetch was still pending when vitest's `execute` rejected pending RPC calls, so
  docs-test failed on EnvironmentTeardownError (run 49179197683).
- Fix (committed): the test waits for `data-assessed-chars` on `[data-studio-root]`, the signal the e2e suite reads.
- #34 evidence collected: product-break arm red (setAttribute removed, test times out); reverted-fix arm red 1 of 1
  and 2 of 16 (held coach import released around the worker's RPC close); repeat green 5/5; green under 8 CPU
  burners on 4 cores 5/5.

## Open questions
None.

## Next steps, in order
1. **P1 · Drive the PR green, raise loop, card**
   - why: docs-test ejects queued PRs
   - where: fix/docs-test-teardown-import
   - done when: PR merged on the owner's word
   - evidence: PR body #34 section; docs-test green on the PR
   - verify: `cd docs && npx vitest run src/components/studio/studio.catalog-after-first-slide.test.tsx`

## Gotchas met
- Vitest only raises EnvironmentTeardownError for a module fetch issued after `rpcDone()` snapshots pending calls and
  still pending at cleanup (node_modules/vitest/dist/chunks/init.*.js `execute`). A fixed delay rarely hits that
  window; jsdom timers die at teardown, so an arm must use Node's own timers.
- Console output from product code is not shown in these runs; log to a file when probing.

## Do not
- Push to a branch another session holds (HARD RULE #31).
