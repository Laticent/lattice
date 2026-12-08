---
origin: 3981
priority: P3
recorded: 2026-12-08
area: engine
severity: low
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/pull/3981
deferred: off-path — a tall-canvas layout for journey, treemap and packet is new behavior in reorient.js, not the label-size change 3981 makes
---

# Wide Mermaid diagrams fall under the type floor on square and portrait decks

```text
  P3 · [no ticket] reorient or reflow wide Mermaid families on a tall canvas
       why now   — PR 3981 measured the 25-type audit deck (.scratch, cuoio) at square and portrait.
                   On the PR's base the export warned TYPE FLOOR on 3 (square) and 5 (portrait)
                   slides; at 3981's final head on 2 and 2 (re-measured 2026-12-08). Still under:
                     - journey (portrait 9.7 -> 9.5 px against a 13.5 px floor; square 9.5 px)
                     - treemap (9.7 px on both)
                     - packet, on the demo deck examples/mermaid-label-size.md at portrait (12.6 px
                       against 13.5; main printed it at 9.4 px and warned on 3 of its slides)
                   Gantt no longer warns: it lays out in slide units that grow with the label size.
                   Each is wide by construction (a time axis, a tiled row) and shrinks to the
                   width of a tall slide. reorient.js turns only flowcharts for portrait.
       fix       — extend the portrait reorientation (shared/reorient.js) or give these families a
                   tall-canvas layout key (journey section stacking, treemap aspect, packet bits per row), then
                   re-measure on square and portrait. Pre-existing; not caused by 3981 (its
                   0.2 px on journey is the larger label size widening an already-wide drawing).
       done when — the 25-type audit deck and examples/mermaid-label-size.md, exported at `--size square`
                   and `--size portrait`, print no TYPE FLOOR warning for journey, treemap or packet.
```
