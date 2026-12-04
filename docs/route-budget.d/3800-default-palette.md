studio: +13
playground: +164

The Playground and the Studio now read the default palette from `lib/core/default-palette.js`
instead of each carrying its own `'cuoio'` / `'indaco'` literal (#1895, PR #3800), so a deck with no
theme resolves to one palette on every path. The module is a 13-byte constant, but two islands share
it, so Rollup ships it as its own chunk: 125 of the playground's bytes are that chunk's wrapper and
39 are the import in `PlaygroundIsland`. Nothing to give back without re-copying the literal, which
is the drift this PR removes.
