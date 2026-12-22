studio: +300
The Studio's eager code grows by approving a lens with its style differences (#4461): the `styles:` field in the Lente
registry and approval (docs/src/lib/lente/registry.ts, approve.ts) and the Check styles wiring in the Studio island. The
check itself and its frames load only when the author presses Check styles. It is spent from the Lente line's allowance
of studio +16,000 bytes, which the owner approved with the plan
(https://github.com/Laticent/lattice/pull/4428#issuecomment-7909841873). CI measured +175 bytes; this declares a little
more for the panel's refactor.
