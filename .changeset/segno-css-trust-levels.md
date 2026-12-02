---
"@laticent/lattice": minor
---

The CSS checks behind the Studio and package gates are now one call, `checkCss`, with a `trust` level that is safe by default.

`checkCss(css, { trust, component, allowImports, checks })` in `lib/core/css-check.js` runs a named set of checks: `'untrusted'` (the default) refuses off-device fetches, script, a malformed `url(`, `@import` outside an allowlist, rules that leave `section.<component>`, shared names without the component's prefix, `@property` and the other at-rules that reach every slide, and a new count check; `'trusted'`, for Lattice's own sheets, runs only the work caps. One check can still be switched off or on, and turning one off at `'untrusted'` is listed in the result's `relaxed`. `gateCss` and `gateThemeCss` now call it and report the same findings as before, in the same order, each with the `check` it belongs to.

Two refusals are new, both at `'untrusted'`. The count check refuses a sheet whose text spells `url(`, `@import` or `image-set(` more often than CSS reads one, so a component draft or a hand-edited theme in the Studio whose comment or string says `url(` is now held out of the preview until that text is reworded. And a sheet nested past 32 levels of `(` or `{` is refused anywhere in the sheet, not only in a selector. Importing a package refuses exactly what it refused before. The component gate is also faster: a median of 25 ms instead of 31 ms on the largest shipped sheet, measured interleaved. Decision `engineering/decisions/2026-12-02-segno-css-trust-levels.md`.
