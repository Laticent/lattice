---
origin: 3981
priority: P3
recorded: 2026-12-09
area: diagram
severity: low
swimlane: engineering/mermaid.md
deferred: off-path — the overlap is the same on main; #3981 changed label sizes, not the journey legend's layout
source: https://github.com/Laticent/lattice/pull/3981
---

# A journey's actor names print on top of each other

```text
  P3 · [no ticket] journey legend: "Author" and "Designer" overlap
       why now   — the #3981 checker saw it on the audit deck's journey slide at venue: hall, and on
                   main (29b5d428) the same. Mermaid stacks the actor legend at a fixed line step that
                   does not follow the label size.
       fix       — find the legend's line step in Mermaid's journey renderer; set it from the label
                   size, or space the legend in the finishing pass as spacePieLegend does for pie.
       done when — the audit deck's journey slide shows each actor name on its own line at 1280,
                   square and hall, light and dark.
```
