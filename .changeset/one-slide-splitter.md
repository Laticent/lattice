---
"@laticent/lattice": patch
---

The Studio and the linter now find a deck's slides and front matter in one place, the same way the engine does. A deck written with `***` or `--- ` between slides, or with a `---` inside a code block, gets its lint underlines on the right slide in the editor. Front matter after a byte-order mark is read as the deck's settings by the chat's edits, the review and the lint, as the engine already reads it. Lint, review and Coach output is unchanged on every deck Lattice ships.
