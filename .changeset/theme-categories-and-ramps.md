---
"@laticent/lattice": minor
---

Every theme now has twelve strong category colors, one hue per category, and two five-step color ramps.

- **Twelve category solids.** `--chart-cat9` to `--chart-cat12` join the eight each palette already curated, with their text inks (`--chart-cat9-ink` … `--chart-cat12-ink`). Like slots 1 to 8, each carries white text at 7:1 on a light slide and 4.5:1 on a dark one, and stands 3:1 off the slide. No chart kind reads slots 9 to 12 yet.
- **One hue per category.** A category's pale fill, text color and chart solid are now one hue, the solid's. Before, several themes drew a category in up to three hues: indaco's category 2 was a yellow fill under a red label beside a rust bar. Diagrams, mindmaps, cards and timelines that color by category change color in 14 of the 15 palettes that curate a cycle (onyx and the colorblind palettes were already one hue, or gray). Bars and other chart solids for categories 1 to 8 do not change.
- **Two ramps.** `--seq-1` … `--seq-5` (the heatmap's five steps, unchanged) and `--div-1` … `--div-5` (a diverging scale between two of the theme's own category colors, with a neutral middle), each step with the ink that reads on it (`--on-seq-N`, `--on-div-N`). Nothing renders them yet.
- The Studio's theme generator gives a new theme the same: twelve solids on the hues of its twelve categories, and both ramps.

Design: `engineering/decisions/2026-11-27-token-system-1-0.md` §8.2. Solver: `node tools/curate-chart-solids.js`; gate: `test/unit/palette/cat-ramps.test.js`.
