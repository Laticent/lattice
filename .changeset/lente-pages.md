---
"@laticent/lente": minor
"@laticent/lattice": patch
---

Lente gains `pages(doc, { lens, pieces })`, the pages a document renders from its source: every heading split, with hidden slides and a leading chunk that renders nothing left out. A host can say how many pages a panes slide splits into at its size. In Lattice Studio, the deck chip, the deck list, the status bar caption and the Coach's pacing now count pages, the way the PDF numbers them. A hidden slide no longer adds one, and a version saved earlier keeps the count it was saved with.

A slide hidden with the old `<!-- hide -->` or `<!-- _hide: true -->` comment is no longer treated as hidden anywhere. The engine stopped reading those comments at the record cut and renders those slides, but the Studio's strip, Present, the narration and the CLI's all-hidden check still treated them as hidden. Write `<!-- @meta{hide} -->`, or run `lattice migrate meta`.
