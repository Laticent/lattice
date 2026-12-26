// The Studio's one home is its own origin, https://feybon.studio (#4223, owner decision 2). The site at
// https://feybon.com never serves the Studio: the one build still writes /studio/, because the Studio's Cloudflare
// Pages project serves that page at its root (docs/scripts/stage-studio-origin.mjs), but feybon.com's deploy drops it
// (docs/scripts/stage-site-origin.mjs), so feybon.com/studio/ is a plain 404. No forward: the owner, 2026-12-26, "it
// can't be a thing. no forwarding". Every link to the Studio on the site names STUDIO_URL.
//
// The one page that still forwards is /gift/: a gift link printed as feybon.com/gift#<token> must store its key in the
// Studio's storage, so that page hands over to feybon.studio/gift/ before it reads the token.

/** The Studio's own origin. */
export const STUDIO_ORIGIN = 'https://feybon.studio';

/** The Studio, as every link on the site names it. */
export const STUDIO_URL = `${STUDIO_ORIGIN}/`;

/** The hosts whose /gift/ forwards: the production site's. */
export const SITE_HOSTS = Object.freeze(['feybon.com', 'www.feybon.com']);

/**
 * Where a visit to the gift page should go instead, or null to stay. PURE: `loc` is a `location`-shaped
 * `{ hostname, pathname, search, hash }`. Spelled for `.toString()` into an inline script: no imports, no outer names.
 */
export function studioForward(loc) {
	if (loc.hostname !== 'feybon.com' && loc.hostname !== 'www.feybon.com') return null;
	return `https://feybon.studio${loc.pathname}${loc.search}${loc.hash}`;
}

/** The inline script the gift page runs first. */
export const STUDIO_FORWARD_SCRIPT = `(function(){var t=(${studioForward.toString()})(location);if(t)location.replace(t);})();`;
