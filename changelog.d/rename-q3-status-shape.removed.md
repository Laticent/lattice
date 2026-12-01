- **Breaking:** `tone:` is now `status-shape:`. Its values stay `stripe`, `edge` and `glow`, and `lint:deck --fix` rewrites an old deck.
- The engine no longer reads `tone:`. A deck that still writes it draws its status markers in the default `stripe` shape
  until `lint:deck --fix` rewrites it: `tone: edge` becomes `status-shape: edge`, and the older `tone: rail` becomes
  `status-shape: stripe`. The old key is a `key-renamed` error.
- The class words stay `tone-stripe`, `tone-edge` and `tone-glow`, so a rewritten deck renders the same slides.
- The lint rule `unknown-tone` is now `unknown-status-shape`, and the slide-record field `tone=` is now `status-shape=`.
