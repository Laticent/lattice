---
---

A flowchart or state chart on a slide below the fold in the playground now draws the same as one in view. The playground skips laying out off-screen slides, and a chart redrawn there when the fonts arrived could measure its shapes at zero: it came out at the wrong size with its line labels missing, and stayed that way after you scrolled to it. A redraw outside live editing also now fits from a cold start, as an export does, so the same deck draws the same chart on every load.
