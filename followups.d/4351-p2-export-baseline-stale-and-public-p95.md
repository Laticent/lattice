---
origin: 4351
priority: P2
recorded: 2026-12-19
area: engine
severity: medium
swimlane: engineering/workflow/performance.md
source: https://github.com/Laticent/lattice/pull/4351
deferred: blocked — any re-bless now waits on the owner's rule for public numbers (machine, condition, p95; command center event d3f0207f), which needs the bench and the requirements generator changed first
---

# The committed export baseline is stale, and the public bench numbers lack their machine and p95

```text
  P2 · [no ticket] re-bless the export tier once the baseline can carry machine, condition and p95
       why now   — test/benchmark/baseline.json on main blesses `export · charts` at 22 slides (the deck has 29)
                   and has no `export · records` row, and its css-check rows count 169 sheets (171 today), so
                   `bench:check -- --export` reports workload drift on any machine (measured 2026-12-19 on #4351's
                   head against main's baseline: SLIDE COUNT CHANGED, NEW and MISSING rows, exit 1). #4351 fixed it with a re-bless, then dropped that commit: the re-bless also moved
                   the public Requirements values (105.11 → 130.88 ms, 316.61 → 418.76 ms) because its host was
                   slower, and the owner's rule (2026-12-19, event d3f0207f) is "numbers are only useful if we
                   spell out the machine they ran on and the condition it was in and the p95 numbers is what we
                   would want". The command center gave that work to #4351's session as a new line of work.
       where     — test/benchmark/engine-bench.mjs (record p95, machine, condition at bless);
                   test/benchmark/baseline.json; engineering/requirements/requirements.yml and
                   tools/build-requirements.js; docs/src/content/docs/reference/requirements.md (generated).
       done when — the page states, for each bench value, the machine (CPU, cores, RAM, OS, runner type), its
                   condition (calibration ms, load during the run, run count) and p95; and the export tier is
                   re-blessed with all three decks at their current slide counts and the css-check rows at today's sheets.
       evidence  — the page at 1440, 820 and 390 px before and after; `bench:check -- --export` with no drift.
       verify    — the owner signs off the page (an externally visible change).
```
