---
"@laticent/lattice": minor
"@laticent/cartiglio": minor
---

A callout on a picture now picks its mark, its strength and its color: `mark=box`, `ring`, `brackets`, `underline` or `dot`, `opacity=` from 10 to 100, and `color=` the theme's primary or `cat-1` to `cat-12`, on one callout or on the whole record.

The first build drew a point as a ring with a filled center dot, and a small control sat hidden under its own mark. A point now takes a ring with no dot and a span a frame, so every mark but `dot` leaves the spot it names in view. A leader leaves the mark's edge on the side facing its label and never crosses the target; a control on the picture's top or bottom edge leaves the short way, out through that edge, so its leader crosses no neighbor. Marks, lines and number badges draw in the theme's primary by default (`--accent` on `--on-accent`), or in a categorical solid (`--cat-N` on `--on-cat`), each stroke over a halo of its own ink. `lattice lint` names a `mark=`, `opacity=` or `color=` the render cannot draw. A label in a lane no longer wraps its last word over the label below, and the PDF writer keeps a gallery's mat under the leaders that cross it. Cartiglio gains `mark`, `opacity` and `tone` on a callout, and `markBounds`, `edgeNearest`, `crosses` and `toneOf`; a ring mark now carries `rx` and `ry` in place of `r`. See `examples/callout-marks.md`.

Labels cover nothing the picture shows either. A leader's label never sits on a split slide's own words; a pin's key moves beside the picture, into an empty part of the text column, or onto the flattest corner of the picture; and a chip goes to the flattest spot that fits, read from the picture's texture. Chips keep a plate on every composition. Cartiglio gains `textureOf`, `busyness` and a `texture` option on `layout`.

Existing decks change in three ways, on purpose. A point callout loses its filled center dot and draws a ring alone. Every mark, leader and badge draws in the theme's primary color (`--accent`) by default, where it took light or dark ink from the picture before; the halo under each stroke stays. A leader label that would sit on a split slide's own words now takes a numbered pin and a key instead. A leader runs straight into its label's number badge; the small end dot it drew there before is gone.
