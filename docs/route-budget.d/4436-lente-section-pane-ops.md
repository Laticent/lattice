studio: +200
The Lente core the Studio loads at startup grows by the section and pane ops' shared pieces (#4436): the `section` address
type, the receipt's `units` and the pane hooks on `DocWriter` (docs/src/lib/lente/apply.ts, types.ts, index.ts); the planner
itself ships in `@laticent/lente/apply`, outside the startup chunk. It is spent from the Lente line's allowance of studio
+16,000 bytes, which the owner approved with the plan (https://github.com/Laticent/lattice/pull/4428#issuecomment-7909841873).
CI measured +1 byte; this declares a little more.
