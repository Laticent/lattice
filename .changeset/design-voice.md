---
"@laticent/lattice": minor
---

Mermaid diagrams now print their text at the slide's own type sizes, and grow with the venue like the charts beside them.

- A diagram's labels follow the label role (`--fs-meta`): 15 px on a laptop slide, where they were 14, and 30.7 px at
  `venue: hall`. A pie's title, slice values and key follow `--fs-body-compact` and `--fs-body` (17.9 and 21.4 px, where
  they were 18, 22 and 20). A portrait or square deck's diagrams read its own sizes. Every exported diagram moves by
  about a pixel at laptop; decks with a `venue:` move more.
- A radar diagram's axis names follow the same label size instead of a fixed 14 px.
- Function-plot sizes its tick labels from the same label role.
- On a phone page, chart labels are measured in the face the slide's `--font-body` resolves to, from the type-set table,
  rather than from a list of class names.
- A palette that lacks a token Mermaid reads no longer paints that part of the diagram black in an export. The build
  warns `voice/missing-token` once, and Mermaid falls back to its own color for it.
