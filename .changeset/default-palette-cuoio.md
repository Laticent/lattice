---
"@laticent/lattice": patch
---

A deck that names no theme now renders in cuoio on every path.

The command line, the Marp export kit and the Studio's export fell back to indaco, while the Playground and `dist/lattice-default.css` used cuoio, so one deck came out in two palettes depending on where you rendered it. The engine now declares its default in `lib/core/default-palette.js`, and the command line, both exports, the default stylesheet, the Marp kit and the Playground's fallback read it. A deck with no `theme:` that you rendered from the command line before this release changes from indaco to cuoio; add `theme: indaco` to its front matter to keep the old look.

The agent pack follows the default too: its decks and paste texts now write `theme: cuoio`, and the README, the CLI guide and the deck skill name cuoio as the default.
