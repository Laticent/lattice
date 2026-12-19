---
origin: 4351
priority: P1
recorded: 2026-12-18
area: engine
severity: medium
swimlane: engineering/decisions/2026-12-12-lente-deck-facts.md
source: https://github.com/Laticent/lattice/pull/4351
deferred: off-path — #4351 fixes the bench's browser-tier page wait; this is Lente's deck-facts cost or budget, red on main before it
---

# `bench:check` exits 1 on `main`: Lente's "facts · all cold (p50) · 100 slides" is over its 5 ms budget

```text
  P1 · [no ticket] bring "facts · all cold (p50) · 100 slides" back under its §6 budget, or re-derive the budget
       why now   — `npm run bench:check` exits 1 on every tree measured on 2026-12-18 ("Lente over its §7
                   budget"), so the check is red for every perf PR, whatever it changes. Measured, not inferred:
                     - sandbox, main 6c678449 (#4351's before arm):  8.52 ms
                     - sandbox, #4351 after arm, bless and check:     8.79, 8.20, 10.27 (under load) ms
                     - perf-nightly dispatch 50396762931, CI runner:  base (main ~24h old) 8.34 ms, head 8.25 ms
                   The 1,000-slide row (13.7 ms against 40) and every other facts row are within budget, so the
                   100-slide cold pass has a fixed cost the budget does not allow for. #4351 touches only the
                   bench's browser-tier page wait, not Lente.
       where     — test/benchmark/lente-bench.mjs (LENTE_BUDGETS, the "all cold" row) and the deck-facts code it
                   times; budget source: engineering/decisions/2026-12-12-lente-deck-facts.md §6.
       done when — the row reads within budget on the sandbox and on a perf-nightly runner, or the decision doc
                   carries a re-derived budget with its measurement.
       evidence  — lente-bench rows before and after, same machine.
       verify    — `npm run bench:check` exits 0 on a quiet sandbox.
```
