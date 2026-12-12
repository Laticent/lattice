---
"@laticent/lattice": patch
---

The README now says exactly what the contrast checks cover: every palette's text colors meet WCAG AA, and the shipped decks are held to a list of known misses that only shrinks.

It used to say decks pass WCAG AA throughout. `test/unit/palette/theme-surface-aa.test.js` gates each palette's text and status colors on the canvas and the card surface on every change. The nightly sweep (`tools/check-player-contrast.js`) compares the shipped decks that changed with `test/oracle/player-contrast.json`, which lists 66 known runs below 4.5:1 and may only shrink. The docs site's introduction and overview pages carry the same wording. Refs #4111.
