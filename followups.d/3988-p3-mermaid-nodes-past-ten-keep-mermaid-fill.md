---
origin: 3988
priority: P3
recorded: 2026-12-08
area: engine
severity: low
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/pull/3988
deferred: off-path — widening the position cycle recolors every diagram family with more than ten nodes (state, ER, treemap), not only sankey, so it needs its own renders and sign-off
---

# Diagram nodes past the tenth keep Mermaid's own fill

```text
  P3 · [no ticket] run the categorical position cycle past ten nodes
       why now   — PR 3988 rendered a twelve-bar sankey (cuoio, light and dark): bars 11 and 12
                   keep Mermaid's Tableau-10 fills (#4e79a7 blue, #f28e2c orange) beside themed
                   bars. mermaid.styles.css colors `g.nodes > g.node:nth-of-type(1..10)` only;
                   the same gap reaches any state, ER or treemap diagram past ten nodes.
                   3988's bands from those bars take a themed fallback (--cat-1-pale).
       fix       — turn the ten nth-of-type rules into eight `:nth-of-type(8n+k)` rules (fewer
                   bytes), and drop the `< 10` limit in shared/baked-figure.js finishSankeySvg so
                   a band follows its bar; render a 12-node sankey, state and ER diagram in light
                   and dark.
       done when — a twelve-node sankey, state and ER diagram in cuoio light and dark show no
                   Mermaid default fill on any node.
```
