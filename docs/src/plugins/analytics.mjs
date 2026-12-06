// The site-wide analytics tag: an Astro integration that puts Google Analytics, in cookieless mode, in the <head> of
// EVERY page the build emits, through `injectScript('head-inline', …)`, the same hook as the old-browser check
// (old-browser-check.mjs). No route can forget it, and a new route gets it with nothing to wire.
//
// What the tag does and why: src/lib/analytics.es5.js and engineering/decisions/2026-12-06-site-analytics.md.
// The origins it reaches are named in scripts/csp.mjs (TAG_ORIGINS), so every page that had a strict policy keeps it.

import fs from 'node:fs';
import { transformSync } from 'esbuild';

/** The site's Google Analytics 4 measurement ID. */
export const GA_MEASUREMENT_ID = 'G-9D67QYW7W5';
/** The only host the tag runs on: production. Dev, the e2e build and the PR previews load nothing. */
export const ANALYTICS_HOST = 'lattice.style';

const source = fs.readFileSync(new URL('../lib/analytics.es5.js', import.meta.url), 'utf8');

/** The tag as every page ships it: the function called once with its ID and host, minified and kept ES5. */
export function minifiedAnalytics(id = GA_MEASUREMENT_ID, host = ANALYTICS_HOST) {
	const call = `(${source.replace(/^function analytics/m, 'function')})(${JSON.stringify(id)}, ${JSON.stringify(host)});`;
	return transformSync(call, { loader: 'js', minify: true, target: 'es5', legalComments: 'none' }).code.trim();
}

export function analytics() {
	return {
		name: 'lattice-analytics',
		hooks: {
			'astro:config:setup': ({ injectScript }) => {
				injectScript('head-inline', minifiedAnalytics());
			},
		},
	};
}
