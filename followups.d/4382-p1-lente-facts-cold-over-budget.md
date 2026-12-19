---
origin: 4382
priority: P1
recorded: 2026-12-19
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §7
deferred: off-path — Lente's facts layer; #4382 touches the sparks and QR modules and the bench's boot tier
source: https://github.com/Laticent/lattice/pull/4382
---

# Lente's cold facts row runs over its 5 ms budget, so `bench:check` exits 1 on main

why now   — `npm run bench:check` exits 1 on `main` (base `b8479a44`) and on #4382 alike. The cause is one row, `facts · all cold (p50) · 100 slides`, which read 6.7, 6.8, 6.9 and 7.8 ms on four runs on the cloud sandbox, against its 5.0 ms budget (`test/benchmark/lente-bench.mjs`). While it is red, a real regression elsewhere in the check is easy to miss.
where     — `test/benchmark/lente-bench.mjs` (the budget table), Lente's facts layer (the code the row times).
done when — the row reads within its budget on the sandbox over 5 runs, or the decision note's §7 states a new budget with the measurement behind it, and `bench:check` exits 0 on `main`.
evidence  — `bench:check` output on #4382's branch and on `main`'s engine files: `facts · all cold (p50) · 100 slides  100  6.737 … 5.0  OVER`, then `Lente over its §7 budget: facts · all cold (p50) · 100 slides.`
verify    — `npm run bench:check` five times on the sandbox; read the Lente group's verdict column.
