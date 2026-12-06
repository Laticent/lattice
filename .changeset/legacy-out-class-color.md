---
"@laticent/lattice": patch
---

A deck's color is `color-mode:` alone. A color word in the deck-wide `class:` (`class: dark`, `light`, `print`, the
pre-1.0 way) no longer sets the canvas, bakes diagrams for a band, or holds off a preset's color mode. `lint:deck`
reports it as `deck-class-color-mode`, an error whose fix writes `color-mode:` and removes the word. A slide's own
`@meta{class=dark}` still overrides the deck. The Studio reads and writes only `color-mode:`.
