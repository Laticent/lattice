/**
 * THE DRAW FRAME'S ASSETS, SERVED TO AN OPAQUE ORIGIN BY THE LOCAL SERVERS.
 *
 * A sandboxed (opaque-origin) preview frame loads Mermaid's ES modules and the engine's fonts from this site, and both
 * are fetched with CORS, so those folders must answer with `Access-Control-Allow-Origin: *`. GitHub Pages (production)
 * sends it on everything and the Cloudflare previews read public/_headers; this plugin is the LOCAL dev and preview
 * servers (the e2e runs on `astro preview`). It acts on those folders ONLY, so Vite's own CORS default (localhost
 * origins only) and Astro's sec-fetch guard still protect the rest of what the dev server can read.
 *
 * Two steps, both scoped to `FRAME_ASSETS`:
 *
 * 1. THE HEADER, forced at `writeHead`. Vite's CORS middleware, which runs after this one, would otherwise echo the
 *    page's origin, and on a 304 revalidation that replaces the cached `*` with an origin the frame (origin `null`)
 *    does not match. Installed directly in `configureServer`, not returned: a returned function runs as a post hook,
 *    after Vite's CORS middleware.
 *
 * 2. PAST ASTRO'S SEC-FETCH GUARD, on the dev server only. The guard (astro/dist/vite-plugin-astro-server/sec-fetch.js)
 *    answers 403 to every cross-site subresource request. The frame's origin is opaque, so each of its requests is
 *    cross-site, and `Origin: null` matches no `security.allowedDomains`. Every module the frame asked for was refused,
 *    the draw host gave Mermaid back, and the page drew every diagram a second time with its own copy, on every dev
 *    load (8 `mermaid.render` calls for 4 diagrams; the built site makes 4). These folders are public static files any
 *    origin may load, so the guard is told a GET or HEAD for them is same-origin. Astro puts its guard at the FRONT of the
 *    stack in its own post hook, so this step goes in front of it from a later post hook: returned from
 *    `configureServer`, it runs after Astro's. `astro preview` has no such guard.
 */

export const FRAME_ASSETS = /^\/playground\/v\/[^/]+\/(?:frames\/|palettes\/fonts\/|katex\/fonts\/)/;

/** @param {{ url?: string }} req */
const isFrameAsset = (req) => FRAME_ASSETS.test((req.url || '').split('?')[0]);

/** @typedef {(req: any, res: any, next: () => void) => void} Middleware */

/** @type {Middleware} */
function allowAnyOrigin(req, res, next) {
	if (isFrameAsset(req)) {
		const writeHead = res.writeHead.bind(res);
		/** @param {any[]} args */
		res.writeHead = (...args) => {
			res.setHeader('Access-Control-Allow-Origin', '*');
			return writeHead(...args);
		};
	}
	next();
}

/** @type {Middleware} */
export function frameAssetsSameOrigin(req, _res, next) {
	if ((req.method === 'GET' || req.method === 'HEAD') && isFrameAsset(req) && req.headers['sec-fetch-site'] === 'cross-site') req.headers['sec-fetch-site'] = 'same-origin';
	next();
}

export default function drawFrameCors() {
	return {
		name: 'lattice-draw-frame-cors',
		/** @param {{ middlewares: { use: (fn: Middleware) => void, stack: { route: string, handle: Middleware }[] } }} server */
		configureServer(server) {
			server.middlewares.use(allowAnyOrigin);
			return () => {
				server.middlewares.stack.unshift({ route: '', handle: frameAssetsSameOrigin });
			};
		},
		/** @param {{ middlewares: { use: (fn: Middleware) => void } }} server */
		configurePreviewServer(server) {
			server.middlewares.use(allowAnyOrigin);
		},
	};
}
