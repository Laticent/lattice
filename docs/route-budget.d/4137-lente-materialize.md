studio: +1124
Lente's approval v2 (`approvalHashV2`, `docLensEligibility`, `lensMembers`), `materialize` and `handOver` reach the Studio
page: `dist` +904 and `StudioIsland` +244 gzip bytes, as CI measured them on 324d818. Only `lensMembers` runs at startup
(the preview's members for a lens that selects by section); the rest is used by the Reader views panel, Present and the
lens preview, which load lazily, but Lente's dist is ONE module, so the bundler keeps every export in the chunk the deck
outline loads at startup. The Lattice cut (lib/core/lente-cut.mjs) stays out of the startup page: the lens preview loads
it on the first lens pick. The rest comes back with the split Lente build, the `@laticent/lente/apply` entry (built in the split-entry PR, `claude/lente-split-apply-entry`).
