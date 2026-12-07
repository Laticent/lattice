---
---

The Playground's on-demand style loader no longer renders a deck twice when a scan brings in new styles: the engine recomposes the stylesheet alone (`render().restyle()`), and the slides are kept.
