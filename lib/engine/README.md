# lib/engine — the owned render engine

THE canonical Markdown→slides engine (it replaced marp-core). Turns Lattice
Markdown into the same `<section>`-per-slide HTML contract Marp produced,
so everything downstream (CSS, transforms, export) is renderer-agnostic.

- `index.js` — `createEngine()` / `render()`, the entry.
- `slides.js` — markdown-it core rulers producing the slide/directive
  token contract.
- `directives.js` — front-matter and `<!-- key: value -->` parsing.
- `css.js` — per-render scaffold + palette CSS emission.
- `themes.js` — the palette store.
- `structural-split.js` — the pane and auto split, run above the masthead lift it applies.
  (KaTeX is the math plugin's, `lib/plugins/math/`; the QR encoder sits beside the QR card,
  `lib/layouts/connect/_qr-card/qr.js`.)
- `background-image.js`, `render-guard.js`. (Video provider resolution moved to
  the shared registry `lib/core/video-providers.mjs`, which the docs site reads too.)

Consumed by `lattice.js` (CLI/PDF), `lib/playground` (browser),
and `tools/export-marp.js`. History: `engineering/marp-independence.md`.

**Gotchas:** the engine's built-in `css` is a minimal stub — callers supply
the real `dist/lattice.css` + palette. And the math and QR renderers are synchronous
BY DESIGN: the headless-Chromium PDF path has raced on async reflow before.
Do not make a substance renderer async.

*(File lists here are a snapshot — `ls` is the truth if they ever disagree.)*
