---
"@laticent/lattice": patch
---

A webpage exported from the Studio now carries the symbol font for glyphs a theme draws in CSS, such as the ✓ and ✗ an accessibility theme puts before a status chip, as the CLI's export always did.
Both exports now pick the symbol font's slices from the same text: the slides, the deck's title and style, and the glyphs its stylesheet draws on those slides.
