---
"@laticent/lente": minor
"@laticent/lattice": minor
---

Approve a reader view with its style differences shown. The Lenses panel's new Check styles compares each kept slide with the same slide in the full deck, as a reader would see it, and lists the slides that look different once the others are dropped (deck CSS that selects a slide by position, #2053). Approving after a check records those differences in the view's `styles:`, and `lattice deck.md out.pdf --lens <id>` then exports when the differences it finds are exactly those, instead of refusing. Any other difference still refuses the export.
