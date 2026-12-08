---
origin: 3981
priority: P3
recorded: 2026-12-08
area: engine
severity: low
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/pull/3981
deferred: off-path — a tall-canvas layout for journey, treemap and gantt is new behavior in reorient.js, not the label-size change 3981 makes
---

# Wide Mermaid diagrams fall under the type floor on square and portrait decks

```text
  P3 · [no ticket] reorient or reflow wide Mermaid families on a tall canvas
       why now   — PR 3981 measured the 25-type audit deck (.scratch, cuoio) at square and portrait.
                   On the PR's base the export warned TYPE FLOOR on 3 (square) and 5 (portrait)
                   slides; with 3981 on 2 and 3. Still under the 7.2 px-equivalent floor:
                     - journey (portrait 9.7 -> 9.5 px against a 13.5 px floor; square 9.5 px)
                     - treemap (9.7 px on both)
                     - gantt (portrait 12.3 px)
                   Each is wide by construction (a time axis, a tiled row) and shrinks to the
                   width of a tall slide. reorient.js turns only flowcharts for portrait.
       fix       — extend the portrait reorientation (shared/reorient.js) or give these families a
                   tall-canvas layout key (journey/gantt section stacking, treemap aspect), then
                   re-measure on square and portrait. Pre-existing; not caused by 3981 (its
                   0.2 px on journey is the larger label size widening an already-wide drawing).
       done when — the 25-type audit deck exported at `--size square` and `--size portrait` prints no
                   TYPE FLOOR warning for journey, treemap or gantt.
```
