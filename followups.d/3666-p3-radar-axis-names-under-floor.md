---
origin: 3666
priority: P3
recorded: 2026-12-05
area: engine
severity: low
swimlane: engineering/mermaid.md
source: https://github.com/Laticent/lattice/issues/3666
deferred: off-path — older than S5 (the design voice); S5 hands the radar the label role, and the radar's own drawing size is what shrinks it
---

# A Mermaid radar's axis names print under the 12 px floor on a laptop slide

```text
  P3 · [no ticket] size a radar's drawing so its axis names print at the label role
       why now   — the radar draws a large viewBox that the figure then scales down, so its axis names
                   (`Speed`, `Cost`) print about 10 px on a 1280 px slide, under the 12 px floor the owner
                   accepted for diagram labels (engineering/mermaid.md §5.1). Since S5 they are SET at the
                   voice's label role (`.radarAxisLabel { font-size: inherit }`, 15 px); the fit undoes it.
       evidence  — examples/design-voice.md slide 4, main and S5 side by side at 110 dpi on 2026-12-05:
                   identical axis names, about 10 px; the flowchart beside them prints its 15 px.
       fix       — set the radar's own size config (`radar.width`/`height`, or its margins) so the drawing
                   fits its box near 1:1, as the flowchart does, or scale the label by the fit.
       done when — the radar slide in examples/design-voice.md prints its axis names at 12 px or more on
                   a 1280 px slide, light and dark, with no name clipped.
```
