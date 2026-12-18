---
"@laticent/lattice": patch
---

A deck saved with a byte-order mark now keeps its `split: rule` setting in the Studio's outline and slide parts, as it already did in the rendered deck.

Lente's adapter and the Studio's part map read `split:` with the mark still in front of the front matter, found none, and fell back to `split: headings`, so they cut heading parts the engine does not draw. They now read through `resolveSourceSplitMode`, which drops one leading mark as the engine does; the engine's own reader is unchanged. A new test also pins that an old `<!-- hide -->` comment hides nothing in Present, Share, Print or the all-hidden export refusal; only `@meta{hide}` hides a slide.
