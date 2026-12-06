---
origin: 3830
priority: P3
recorded: 2026-12-05
area: engine
severity: low
swimlane: lib/core/meta-door.mjs
deferred: off-path — #3830 is spec text; this is a linter coverage gap
source: https://github.com/Laticent/lattice/pull/3830
---

# A record that repeats `layout` or `class` gets no `meta-record` finding

```text
  P3 · [no ticket] report a repeated layout/class field inside one @meta record
       why now   — #3830's fact-check: LFM 1.0 §2.3 says a repeated field is reported
                   (`meta-record`). `<!-- @meta{layout=content, layout=title} -->` and
                   `class=dense, class=dense` produce no finding; a repeated `lens` does
                   (`meta-repeated-key`). Across two records the linter reports
                   `meta-class-overridden` instead, which is fine.
       done when — a repeated layout or class inside one record reports meta-record /
                   meta-repeated-key, with a test that fails on today's code.
```
