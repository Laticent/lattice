studio: +2

The Studio's built-in Getting started deck (`docs/src/components/studio/decks.ts`, a mirror of
`examples/getting-started.md`) now says "No Lattice account" instead of "No account", because the
AI features sign in to the reader's own provider account (#4111, finding 3). The one added word costs
2 gzip bytes in `_astro/deck-shelf-bridge`. Nothing to give back: the sentence is the fix.
