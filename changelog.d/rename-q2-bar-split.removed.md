- **Breaking:** `bar` splits by meaning: `progress-track: bar` is now `line`, and `eyebrow: bar` and `stamp-shape: bar` are now `stroke`, and `lint:deck --fix` rewrites an old deck.
- The engine no longer reads `bar` on these three keys. A deck that still writes it renders that key's default until
  `lint:deck --fix` rewrites it: `progress-track: edge bar` becomes `progress-track: edge line`, `eyebrow: bar` becomes
  `eyebrow: stroke`, and `stamp-shape: bar` becomes `stamp-shape: stroke`. Each is a `key-renamed` error. The older
  spellings go straight to the new word: `progress-rail: edge bar` becomes `progress-track: edge line`, and
  `stamp: bar` becomes `stamp-shape: stroke`.
- The slide classes follow: `progress-track-bar` is `progress-track-line`, `eyebrow-bar` is `eyebrow-stroke`, and
  `stamp-shape-bar` is `stamp-shape-stroke`. Each old class is an `unknown-class` error whose fix writes the new one. The
  class names inside an exported HTML deck change with them, and so does the rail's own `bar-auto` (now `line-auto`); the
  rendered pixels do not.
- The `editorial` preset sets `eyebrow: stroke`, and the Studio offers **Line** and **Stroke** where it offered **Bar**.
