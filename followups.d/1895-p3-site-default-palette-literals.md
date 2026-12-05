---
origin: 1895
priority: P3
recorded: 2026-12-05
area: website
severity: low
swimlane: design/theming.md
deferred: blocked — owner: "literals after 1.0" (2026-12-05, via command center)
source: https://github.com/Laticent/lattice/pull/3800
---

# Route the docs site's default-palette literals through `lib/core/default-palette.js`

```text
  P3 · [no ticket] make the site's 5 'cuoio' literals read DEFAULT_PALETTE
       why now   — #3800 declared the engine's default once, in lib/core/default-palette.js. The docs
                   site keeps its own copies: docs/src/lib/site-chrome.ts DEFAULT_PALETTE (the Studio's
                   starting palette), docs/src/lib/playground-engine.ts:134,
                   docs/src/playground/single-slide-render.ts:318, tools/vscode-harness/kit-deck.mjs:18,
                   and the layouts' data-palette="cuoio". They all say cuoio today, so nothing renders
                   wrong; they can drift. The owner deferred it until after 1.0.
       done when — each reads DEFAULT_PALETTE, and test/unit/palette/default-palette.test.js fails on a
                   site literal that names any palette (not only a non-default one), with a failing arm.
```
