---
"@laticent/lattice": patch
---

`lattice facts` now counts the pages the engine draws for a deck saved with a byte-order mark and `split: rule`.

The file is read with the mark still in front of the front matter. Lente's adapter found no `split:` there, fell back to `split: headings`, and counted every heading as a page: `pages.written 2` for a deck the engine renders as one. Lente's adapter and the Studio's part map now read through `resolveSourceSplitMode`, which drops one leading mark as the engine does. The engine's own reader is unchanged. The Studio drops the mark when it opens a file, so it showed the right parts already; its reader now matches anyway. New tests also pin that an old `<!-- hide -->` comment hides nothing in Present, Share, Print or the all-hidden export refusal. Only `@meta{hide}` hides a slide.
