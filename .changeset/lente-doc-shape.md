---
"@laticent/lente": minor
"@laticent/lattice": patch
---

Lente now keeps one `Doc` per open document. `openDoc(adapter, text)` cuts the text into units through a host's adapter, and `doc.type(text)` returns the next `Doc` and a change record: the units added, removed, moved and edited, by id, the lenses the edit touched, and where a reader on a deleted unit should land. Ids survive edits, and a deleted unit's id is never handed to its neighbor. `@laticent/lattice` now depends on `@laticent/lente`: the Studio's slide outline reads Lattice decks through Lente's adapter in `lib/core/lente-host.mjs`.
