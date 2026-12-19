---
origin: 4351
priority: P1
recorded: 2026-12-18
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-12-lente-deck-facts.md
source: https://github.com/Laticent/lattice/pull/4351
deferred: off-path — the cold row is fixed (2026-12-19, the §6 note); these rows are other Lente gates near their spread
---

# `bench:check` still exits 1 on some runs: three Lente gates run at their noise

```text
  P1 · [no ticket] make `npm run bench:check` exit 0 reliably on a quiet sandbox
       why now   — the "facts · all cold (p50) · 100 slides" row this note first carried is fixed: 8.65 → 3.82 ms in
                   `bench:check` (2026-12-12-lente-deck-facts.md §6, "The cold row over its gate"). Four runs on
                   2026-12-19 still exited 1, each time on a different row, none touched by that fix:
                     - facts · watch dispatch, 20 watchers · 100 slides:   0.072–0.101 ms, gate 0.1
                     - facts · watch dispatch, 20 watchers · 1,000 slides: 0.154–0.225 ms, gate 0.2
                     - lente · type() · 1,000 slides:                       up to 4.92 ms, gate 4.5
                   A smaller in-process regex slowdown (~1.8x, cause not found) remains in the bench's process and may
                   be part of it.
       where     — test/benchmark/lente-bench.mjs (LENTE_BUDGETS); the in-process state engine-bench leaves behind.
       done when — `npm run bench:check` exits 0 on five quiet runs, and a perf-nightly runner reads the cold row within
                   budget; or the owner re-derives a gate with its measurement.
       evidence  — the rows from each run, same machine.
       verify    — `npm run bench:check` exits 0.
```
