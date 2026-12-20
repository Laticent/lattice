studio: +4098
playground: +18
home: +20
Lente's `applyOps` (the planner, the result check and receipts, spine §5) and its `pages` and `rendered` views now reach
the Studio page: `dist` +11,981 and `lens-carrier` −7,982 gzip bytes, as CI measured them on d249c11 (the Lente chunk
moved out of `lens-carrier` into its own), plus `slide-hidden` +384 (the hide reader that reads only `@meta{hide}`, as
the engine does) and `deck-outline` +246 (`deckPageCount`). The Studio loads `deck-apply.ts` and the Lattice writer on
the first slide op, but Lente's dist is ONE module, so the bundler keeps every export any importer uses, the lazy
`applyOps` included, in the chunk the deck outline loads at startup. Given back: deck-ops' slot writer moved to
`docs/src/lib/deck-slots.mjs` (−537). The rest comes back with a split Lente build (an `apply` entry beside the index),
the `@laticent/lente/apply` entry (built in the split-entry PR, `claude/lente-split-apply-entry`). StudioShell +64 on 928ff1f: it fetches deck-apply.ts once mounted
and runs the slide ops synchronously after, so a focus change can no longer drop a gallery insert. Playground +18 and home +20: the single-slide preview's prelude reads
hides through the same reader.
