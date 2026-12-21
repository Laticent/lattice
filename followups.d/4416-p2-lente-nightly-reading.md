---
origin: 4416
priority: P2
recorded: 2026-12-21
area: engine
severity: low
swimlane: engineering/decisions/2026-12-12-lente-deck-facts.md §6
deferred: blocked — only a perf-nightly run after #4416 merges can show it
source: https://github.com/Laticent/lattice/pull/4416
---

# Read the Lente rows in the first perf-nightly after #4416

why now   — followup 4351-p1's "done when" had two halves: `bench:check` exits 0 on five quiet runs (#4416 shows ten, plus
            five under load), and a perf-nightly runner reads the cold row within budget. Only the second is left, and only
            a nightly after the merge can show it.
where     — the perf-nightly workflow's head arm (`npm run bench`); the Lente group now runs in its own process and prints
            its table there. The base arm runs head's engine-bench beside base's lente-bench, which ignores `--json`, so
            that arm reports the group as skipped until the base has #4416 too.
done when — the first nightly after the merge shows every `lente ·` and `facts ·` row within its gate on the head arm.
evidence  — the nightly run's Lente table.
verify    — open the first perf-nightly run after the merge and read the Lente group's verdict column.
