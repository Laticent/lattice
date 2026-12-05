---
"@laticent/lattice": minor
---

Mermaid diagrams now print their text at the slide's own type sizes, on every deck shape, venue and `scale-*`.

- A diagram's labels print at the slide's label size (`--fs-meta`): 15 px on a laptop slide, where they were 14,
  29.2 px at `venue: hall`, and 36 px on a square or story deck, whose default venue is `phone`. A pie's title, slice
  values and key follow `--fs-body-compact` and `--fs-body` (17.9 and 21.4 px at laptop, where they were 18, 22 and 20).
  A `scale-*` class moves them with the rest of the slide. Every exported diagram moves by about a pixel at laptop;
  square, portrait and story decks and decks with a `venue:` or `scale-*` move more.
- The venue and deck-shape type rules in the stylesheet are now generated from one table, which the diagram sizes also
  read, so the two cannot drift. The rules are unchanged.
- A radar diagram's axis names follow the same label size instead of a fixed 14 px.
- Function-plot sizes its tick labels from the same label role.
- On a phone page, chart labels are measured in the face the slide's `--font-body` resolves to, from the type-set table,
  rather than from a list of class names.
- A palette that lacks a token Mermaid reads no longer paints that part of the diagram black in an export. The build
  warns `voice/missing-token` once, and Mermaid falls back to its own color for it.
