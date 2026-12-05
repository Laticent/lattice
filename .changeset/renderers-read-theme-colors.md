---
"@laticent/lattice": minor
---

Charts, sparks and icons now paint the colors the theme picks instead of mixing their own.

- **Category tints** (a flowchart slot, a quadrant region, a matrix-grid cell, a spark or icon tile) are the theme's pale category color, `--cat-N-fill`, and the label on them is the theme's ink for that fill, `--cat-on-fill`. On a dark slide these tints are now the theme's jewel tones instead of a darkened mix.
- **Status tints** (a flowchart status node) are the theme's pale status color, `--pass-bg` and so on. `--info-bg` and `--mute-bg` join the engine base, so every status has one.
- **Ramps:** the heatmap reads the theme's `--seq-1` … `--seq-5` and `--on-seq-N` (the same colors it painted before), and the journey's mood scale reads the same ramp. An empty heatmap cell and the map's neutral read `--div-3`.
- **Neutral tints** (bullet bands, a tower layer, the journey stage ribbon, roadmap headers) are see-through washes of a theme color over what is under them. Kanban cards and the journey's task tints keep their opaque fills, so PowerPoint export still draws them as native shapes.
- Word clouds paint each word in the theme's text ink for its category. The tower's figures take the one ink every category solid carries. The dark hub-spoke hub is the theme's secondary text color.
- Print mode carries the new ramps and slots 9 to 12 (`--print-seq-N`, `--print-div-N`, `--print-chart-9` … `12`).

Still computed, each with its reason in `test/unit/palette/renderer-reads.test.js`: kanban's card fills and the journey's task tints (for the export), the risk matrix's critical band, hub-spoke's group-disc lightness guard and icon ink, the map's continuous choropleth, and the chart finishes' etch and tone treatments. Design: `engineering/decisions/2026-11-27-token-system-1-0.md` §9.10.
