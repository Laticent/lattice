// The docs site's stand-in for lib/core/lente-places-load.js (docs/astro.config.mjs). The Studio now shows a deck's
// front-matter `style:` (engineering/decisions/2026-12-22-positional-css.md §3b), so a lens's cut must keep each slide's
// full-deck place as the CLI's does, or a rule written for page 4 lands on another slide of the lens. The rewrite
// (lib/core/lente-places.mjs) is not boot weight: it loads on demand, through `installLensPlaces`, for a deck that could
// hold a positional rule. Until it has loaded this answers null and the cut is kept as written, so every lens caller
// awaits the install before it cuts (docs/src/lib/lens-places.ts).

/** @type {typeof import('../../../lib/core/lente-places.mjs') | null} */
let places = null;
/** @type {Promise<void> | null} */
let pending = null;

export default () => places;

/** Load the place rewrite once; every later call returns the same promise. A failed load is retried on the next call. */
export function installLensPlaces() {
	pending ??= import('../../../lib/core/lente-places.mjs').then(
		(m) => {
			places = m;
		},
		(e) => {
			pending = null;
			throw e;
		},
	);
	return pending;
}

/** Whether the rewrite has loaded. */
export function lensPlacesInstalled() {
	return places !== null;
}
