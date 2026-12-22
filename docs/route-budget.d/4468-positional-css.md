studio: +160
playground: +100
The Studio's one-slide preview carries each slide's full-deck place (#4468): `supplyablePosition` returns `at` and `of`,
and the slice cache keys on them (lib/diagnostics/slice-equivalence-core.mjs, docs/src/playground/single-slide-render.ts),
so a slide alone earns the positional classes it earns in its deck, and the slice check reads both shapes of the
stamp. CI measured +152 bytes; spent from the Lente line's
allowance of studio +16,000 bytes, approved with the plan (https://github.com/Laticent/lattice/pull/4428#issuecomment-7909841873).
On the playground page the shared render path gains the on-demand load of the positional rewrite (docs/src/lib/ensure-charts.ts
`ensurePositional`, render-engine.ts): CI measured +73 bytes.
