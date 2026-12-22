---
origin: 4429
priority: P2
recorded: 2026-12-21
area: engine
severity: low
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §7
source: https://github.com/Laticent/lattice/pull/4429
deferred: off-path — the row is #4416's and its cost is the editor's rope flatten and the deck model; #4429 does not move it (A/B below)
---

# The `lente · type() · 1,000 slides` gate reads near its limit beside other work

why now   — #4429 ran the Lente group ten times (five quiet, five beside two CPU-bound processes on this 4-core container).
            One loaded run read `type() · 1,000 slides` at 4.95 ms against its 4.5 ms gate. `main` itself, measured the
            same day with the row's own loop, read 2.36 to 3.81 ms quiet (seven runs), so the row sits closer to its gate
            than #4416's ten runs showed (2.42 to 3.66). #4429 does not move it: an A/B of the row on `main` and on #4429
            read 3.04 and 3.08 ms. `bench:check` is on demand, not a CI gate, so nothing blocks; a loaded box can fail it.
where     — test/benchmark/lente-bench.mjs `run`, the `type()` rows; the cost is the Studio's flatten of a fresh rope and
            the deck model's update (§7, "Measured again").
done when — ten `bench:check` runs, five beside two CPU-bound processes, all inside the gate, with no gate moved; or the
            owner's word on a gate that reads the median of more runs.
evidence  — the ten runs' table.
verify    — `node test/benchmark/lente-bench.mjs` ten times, five with two `while :; do :; done` loops running.
