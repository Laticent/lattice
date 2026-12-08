---
origin: 3830
priority: P2
recorded: 2026-12-05
area: chart
severity: medium
swimlane: lib/plugins/chart-family/kinds/bar/bar.docs.md
deferred: off-path — #3830 writes the rule; this is the registry and code
source: https://github.com/Laticent/lattice/pull/3830
---

# Every chart reads its list and table, and their inline code, as data

```text
  P2 · [no ticket] declare every chart's list and table as data in grammar.json
       why now   — owner, 2026-12-05 on #3830: "the list is data and the inline code is data."
                   LFM 1.0 §5.1 rule 4 now says so for every component in the `chart` bucket (28).
                   grammar.json publishes `dataSlots` for only 3 (flowchart, hub-spoke,
                   state-chart), so the other 25 don't say where their data is, and a `{…}` span
                   in their rows may still read as a pill on some surface.
                   Also: hub-spoke's rowDepth {default:2, tiered:3} today treats a deeper row's
                   span as notation; under §5.1 rule 4 a deeper row is still data.
       done when — all 28 publish their data places; a test walks the chart bucket and fails
                   when a chart's row span renders as a pill.
```
