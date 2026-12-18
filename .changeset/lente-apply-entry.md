---
"@laticent/lattice": patch
---

Lattice Studio loads about 2.5 KB less JavaScript at startup. The slide strip's and the palette's slide operations now load Lente's planner on first use, from its own `@laticent/lente/apply` entry, instead of carrying it in the startup bundle.
