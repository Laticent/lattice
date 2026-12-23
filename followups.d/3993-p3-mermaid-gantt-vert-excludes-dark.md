---
origin: 3993
priority: P3
recorded: 2026-12-08
area: engine
severity: medium
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/pull/3993
deferred: off-path — two gantt palette keys Lattice never mapped; pre-existing, and 3993 is the bar colors, not the gantt's other marks
---

# A gantt's vert label and its excluded days keep Mermaid's light-canvas colors on a dark deck

```text
  P3 · [no ticket] map the gantt's vertLineColor and excludeBkgColor to palette tokens
       why now   — the 3993 checker rendered a gantt with a `vert` marker and `excludes weekends`:
                   on dark decks the vert label is Mermaid's default navy rgb(0, 0, 128) on the
                   canvas (1.09:1 concrete-dark, 1.17:1 cuoio-dark, 1.31:1 onyx-dark), and the
                   excluded-day bands are light gray. Neither key is in
                   lib/plugins/mermaid/shared/mermaid-theme-map.js (0 hits on main).
       fix       — map `vertLineColor` to the canvas line/ink (`--mermaid-line`) and
                   `excludeBkgColor` to a quiet canvas wash (the containment tier,
                   `--mermaid-container`); render a gantt with both in cuoio and cuoio-dark.
       done when — that gantt shows the vert label at 4.5:1 or more and excluded days as a quiet
                   band in both modes, with a unit test pinning both keys in the theme map.
```
