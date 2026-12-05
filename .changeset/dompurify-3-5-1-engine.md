---
"@laticent/lattice": patch
---

The engine now requires DOMPurify 3.5.1 or later, and the copy it loads and bundles is 3.5.1.

`@laticent/lattice` declared `dompurify ^3.4.17`. The repository root now pins every copy in its install tree to `^3.5.1` through `overrides`, so the engine, the built bundles and the exported player's speech-projection bundle all carry the same 3.5.1 copy. Sanitizer output for slide content is unchanged: across 418 gallery and example decks (3,708 slides), 3.4.17 and 3.5.1 return byte-identical HTML.
