---
"@laticent/lattice": patch
---

Rehearsal in Lattice Studio now plans the same slides the presentation shows, even before the engine has rendered the deck. A slide that splits at its second heading counts as two slides, a hidden slide is left out, and an empty slide keeps its place. Before, the early plan skipped empty slides and timed hidden ones, so its timings could fall on the wrong slides.
