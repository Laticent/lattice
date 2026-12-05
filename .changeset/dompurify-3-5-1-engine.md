---
"@laticent/lattice": patch
---

The engine now requires DOMPurify 3.5.1 or later, and the copy it loads and bundles is 3.5.1.

`@laticent/lattice` declared `dompurify ^3.4.17`. The repository root now holds its install tree to one copy, `^3.5.1`, through `overrides.dompurify`, so the engine, the built bundles and the speech-projection bundle all carry the same 3.5.1 copy. Sanitizer output for slide content is unchanged.
