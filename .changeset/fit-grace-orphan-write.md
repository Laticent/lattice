---
"@laticent/lattice": patch
---

An export stopped mid-way no longer leaves a stray `.fit-grace-*.html` file beside your deck.

When an export that was trying fit-grace claims was killed, the trial render it had started could finish and write its HTML before noticing the export was gone: it checked for its parent on a 250ms timer, and a timer cannot fire while the render is doing synchronous work. A trial render now also checks at every file write, so once its export has died it writes nothing, and it removes any file it wrote before the export died.
