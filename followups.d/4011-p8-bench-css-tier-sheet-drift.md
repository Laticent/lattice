---
origin: 4011
priority: P8
recorded: 2026-12-11
area: infra
severity: low
swimlane: test/benchmark/engine-bench.mjs
deferred: off-path — a re-bless of the CSS tier must run on the machine class that blessed baseline.json (2.30GHz Xeon); this sandbox is 2.10GHz
source: https://github.com/Laticent/lattice/pull/4011
---

# `bench:check` drifts on main: the CSS tier counts 169 sheets, the baseline 168

why now   — Every `npm run bench:check` on main exits 1 with "Workload/dataset set drifted", so a real regression in
            another tier is read past. #3562 (2026-12-05) added a sheet under `lib/` after the baseline's last bless
            (#3769, 2026-12-02), so `css · untrusted · 169 sheets` reads NEW and the `168 sheets` rows read MISSING.
where     — `cssCheckTier` in `test/benchmark/engine-bench.mjs` (its corpus is `git ls-files themes/*.css lib/*.css`);
            `test/benchmark/baseline.json` `cssCheckDatasets`.
done when — `npm run bench:check` on main prints no NEW or MISSING row for the CSS tier.
evidence  — Found running `bench:check -- --callouts` on #4011: lines "css · untrusted · 169 sheets NEW (re-bless)".
verify    — `npm run bench:bless` on the blessing machine class, then `bench:check` exits 0. A tier keyed on a sheet
            count drifts with every new sheet: consider naming the row without the count.
