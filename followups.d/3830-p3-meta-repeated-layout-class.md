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

# A record that repeats `class` gets no `meta-record` finding

```text
  P3 · [no ticket] report a repeated class field inside one @meta record
       why now   — #3830's fact-check: LFM 1.0 §2.3 says a repeated field is reported
                   (`meta-record`). The layout half is done: `layout=content, layout=title`
                   now reports `meta-record [meta-layout-twice]` (lib/core/meta-door.mjs:282).
                   `class=dense, class=dense` still produces no finding (checked with
                   `npm run lint:deck` on main 3d6e4eb, 2026-12-11); a repeated `lens` does
                   (`meta-repeated-key`). Across two records the linter reports
                   `meta-class-overridden` instead, which is fine.
       done when — a repeated class inside one record reports meta-record / meta-repeated-key,
                   with a test that fails on today's code.
```
