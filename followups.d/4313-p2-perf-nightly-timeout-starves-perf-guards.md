---
origin: 4313
priority: P2
recorded: 2026-12-18
area: infra
deferred: off-path — a CI change to perf-nightly.yml needs the owner (SECOND FILTER), and #4313 is about the chat guard, not the bench
severity: medium
swimlane: engineering/decisions/2026-08-03-performance-guard.md
source: https://github.com/Laticent/lattice/pull/4313
---

# On a slow runner, perf-nightly's engine bench uses up the job's 45 minutes and the @perf guards never run

```text
  P2 · [no ticket] keep the @perf ceilings measured when the engine bench runs long
       why now   — Two workflow_dispatch runs of perf-nightly.yml on 2026-12-18 (50307881866,
                   50318146841) were cancelled by engine-perf's `timeout-minutes: 45`. "Bench — head"
                   took 28 min in both, against 8-9 min on that morning's scheduled runs
                   (50286840171), with no engine code changed between them (checker on #4313,
                   `git diff --name-only 3c7598d 8a33bc3`). The @perf step comes after both benches,
                   so it got no reading: the preview ceilings and the chat typing guard
                   (chat-typing-perf.spec.ts) went unmeasured, and a cancelled run files nothing.
       options   — run the @perf step before the benches, or in its own job with its own timeout;
                   or raise the timeout. Each is a CI change: the owner's call (SECOND FILTER).
       done when — a run whose benches overrun still reports the @perf ceilings.
       evidence  — the two cancelled runs above; step timings from the jobs API.
```
