---
"@laticent/lattice": patch
---

A deck's color is `color-mode:` alone. A color word in the deck-wide `class:` (`class: dark`, `light`, `print`, the
pre-1.0 way) no longer sets the canvas, bakes diagrams for a band, or holds off a preset's color mode. `lint:deck`
reports it as `deck-class-color-mode`, an error whose fix writes `color-mode:` and removes the word, in the front matter
or in a Marp bundle's settings block; the Marp kit now teaches `color-mode: dark` there. A slide's own
`@meta{class=dark}` still overrides the deck. The Studio reads and writes only `color-mode:`, and no longer offers the
color words when it completes a deck-wide `class:`. An exported player (`--player`) opens in the deck's `color-mode:`
too; a pre-1.0 `class: dark` deck used to render light but open its player dark.
