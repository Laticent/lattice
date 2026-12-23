---
"@laticent/lattice": patch
---

A reader view (lens) keeps each slide's place in the full deck. Deck CSS that picks a slide by its place
(`section:nth-of-type(4)`) still styles that slide when the lens shows it second, so `--lens` and `--player --lenses`
export such a deck instead of refusing it. A rule that picks a slide by its neighbor (`section + section`) is left as
written, and the export still refuses when it would change a kept slide.
