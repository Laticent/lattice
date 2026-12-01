---
origin: 3656
priority: P3
recorded: 2026-11-30
area: infra
deferred: off-path — changing the shared cache actions goes past the owner-approved D (direct ci.yml cache steps) and needs its own CI OK; 0 bytes affected today
severity: low
swimlane: engineering/decisions/2026-11-29-ci-time-and-cost.md
source: https://github.com/Laticent/lattice/issues/3656
---

# The shared cache actions can still save from the merge queue

```text
  P3 · [no ticket] give apt-cached and playwright-browsers a restore-only mode for the queue
       why now   — #3656 D stopped the cache steps written in ci.yml from saving in the merge queue,
                   where a save lands under a gh-readonly-queue ref no later run reads but still counts
                   toward the 10 GB limit. The checker found two shared actions it does not cover:
                   .github/actions/apt-cached (action.yml ~line 48) and playwright-browsers (~line 87)
                   both use actions/cache@v4, called from queue jobs unit, integration,
                   integration-venue and player-webkit. After a runner-image bump a near-miss restore
                   there saves a new entry under the queue ref. Measured 2026-11-30: 0 bytes of apt or
                   Playwright entries under queue refs (the warmer's cache usage job), so low value now.
       where     — the two action.yml files; their calls in ci.yml; apt-cache-warm.yml relies on their saves.
       done when — each action takes a save input (restore plus save split), queue calls pass false, and
                   test/unit/tools/ci-queue-cache-saves.test.js reads composite actions too.
       cost      — two action edits plus the test; a CI change, so it needs the owner's OK.
```
