// The Studio's home is its own origin, https://feybon.studio (#4223, owner decision 2). The site at https://feybon.com
// still builds /studio/, because the Studio's Cloudflare Pages project serves that same build at its root
// (docs/scripts/stage-studio-origin.mjs). On feybon.com the page forwards to feybon.studio before anything else runs,
// path and query kept, so a person's decks never split between two origins' storage. Previews, dev and the e2e
// builds keep their own /studio/: only the production site's hosts forward.

/** The Studio's own origin. */
export const STUDIO_ORIGIN = 'https://feybon.studio';

/** The hosts whose /studio/ forwards: the production site's. */
export const SITE_HOSTS = Object.freeze(['feybon.com', 'www.feybon.com']);

/**
 * Where a visit to the Studio page should go instead, or null to stay. PURE: `loc` is a `location`-shaped
 * `{ hostname, pathname, search, hash }`. Spelled for `.toString()` into an inline script: no imports, no outer names.
 */
export function studioForward(loc) {
	if (loc.hostname !== 'feybon.com' && loc.hostname !== 'www.feybon.com') return null;
	return `https://feybon.studio${loc.pathname.replace(/^\/studio(?:\/|$)/, '/')}${loc.search}${loc.hash}`;
}

/** The inline script the Studio page runs first. */
export const STUDIO_FORWARD_SCRIPT = `(function(){var t=(${studioForward.toString()})(location);if(t)location.replace(t);})();`;
