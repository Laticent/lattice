---
origin: 4436
priority: P2
recorded: 2026-12-21
area: engine
severity: low
swimlane: engineering/decisions/2026-12-11-lente-deck-state-machine.md §7
deferred: large — the cost sits in lib/core/lente-host.mjs's settings re-read, outside #4436's planner, and its cause is not yet known
source: https://github.com/Laticent/lattice/pull/4436
---

# Section ops run past §7's one-region budget, cause unknown

why now   — #4436 benched `section.move`, `section.copy` and `section.delete` and reported them, not gated: at 1,000 slides a
            move toward the end takes 20 to 31 ms and toward the front about 6, against §7's 8 ms for one `apply()` op.
            Ruled out: carried settings (the bench deck has no `carry` record), repeated slides (a deck of distinct slides
            is as slow) and the re-cut (`localEdits` returns two local edits either way). A CPU profile of the slow
            direction puts most of the time in lib/core/lente-host.mjs `settingsFrom` and `modelSettings` and in the
            record memo's `memoGet` and `memoSet` (lib/core/meta-memo.mjs), not in the planner.
where     — lib/core/lente-host.mjs, the settings re-read an update runs over the slides a move spans; docs/src/lib/lente/apply.ts
            `applyOps` (the planner's moves, one per slide).
done when — the three section rows are gated at §7's `apply()` budget (2 / 8 ms) and pass ten runs, five under load.
evidence  — the bench table before and after, and the profile that names the cause.
verify    — `node test/benchmark/lente-bench.mjs`, the `apply() section.*` rows.
