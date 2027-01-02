// Post-build step: page counts with Cloudflare Web Analytics on our two production origins, feybon.com (the docs site)
// and feybon.studio (the Studio). The owner's call, 2026-12-26: "turn it on", for those two; feybon.org only redirects.
// Full reasoning and measurements: engineering/decisions/2026-12-26-web-analytics.md.
//
// WHAT IT WRITES. One small inline script at the end of every page's <head>. It starts the beacon only when the page is
// served from one of the two hostnames in SITE_TOKENS, each with its own site's token. Everywhere else it does nothing:
// the desktop app (which bundles this same build from docs/dist), the PR previews, a local build, the e2e run. One build,
// so the same bytes ship to both origins and the CSP hash is the same on every page.
//
// WHAT THE BEACON SENDS. Cloudflare's beacon reports the page's address and the referrer's, each without the query, the
// fragment and any user:password (`ot()` in beacon.min.js, read 2026-12-26), plus load timings. Its web-vitals report
// also names the largest element's resource address (`lcp.url`, NOT stripped) and CSS selectors of the elements behind
// the largest paint, layout shift and slowest interaction. The Studio keeps every personal value out of its paths: the
// open deck is `?deck=`, a gift key and a live link are fragments. No cookie. privacy.md §Page counts says all of this.
//
// ONE COUNT PER LOAD. `spa: false`: the beacon counts a page load and nothing else. With its default, Chromium's
// Navigation API path counts every `history.replaceState` that changes the URL as a new page view, and the Studio
// rewrites `?deck=` on every deck switch, the Playground its query on every slide. The docs site has no client-side
// router, so every page view is a full load and nothing is lost.
//
// WHICH PAGES. Every built page but a redirect stub (its target counts the visit) and the engine's own files under
// `playground/v/` (frames and samples, never a page a reader opens).
//
// THE POLICY. csp.mjs admits exactly BEACON_SRC in script-src and REPORT_ORIGIN in connect-src, on the pages whose code
// names BEACON_SRC (BEACONS there): the one pinned file, never the host. The loader adds the file's SRI hash.
//
// Runs before csp.mjs, so the policy hashes the loader. `--check` (last in the build, beside `csp.mjs --check`) fails on a
// page without exactly one current loader, or a redirect stub with one. Idempotent: re-run it and nothing changes.
//
//   node scripts/web-analytics.mjs [--check] [--dist=<dir>]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The beacon, pinned: Cloudflare's versioned file (the one Pages Web Analytics injects), by its exact URL and its
 *  SHA-512. A third-party script on this site needs both a pin and SRI (2026-09-03-self-hosted-runtime-deps.md, "If
 *  one is ever added back, it needs both"): it runs in the origin that holds the visitor's keys. If Cloudflare ever
 *  serves other bytes there, the browser refuses the file and counting stops; nothing else on the page changes.
 *  Read 2026-12-26: the same 31,853 bytes as the floating `/beacon.min.js` (`versions.js` 2026.10.1). A bump re-reads
 *  what the new file sends (privacy.md §Page counts) before it changes these two lines. */
export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js/vce701823e78c4301a35b7e07294d87301792088814092';
export const BEACON_SRI = 'sha512-UKNk8GbxkABxKcXYuLkO16EleLGUkcvJWtpSNmExE0Too3ZaFAxTscNWEc1OdAv5/BikHawapSCaiD2XCmp+Bw==';
/** Where the beacon sends its report (`/cdn-cgi/rum`). */
export const REPORT_ORIGIN = 'https://cloudflareinsights.com';
/** Each production hostname and its Web Analytics site's token: a public beacon token, not a secret. Each is the
 *  manual-snippet token of that host's site on the Laticent account (feybon.com: site_tag 6a38c960…; feybon.studio:
 *  site_tag 9b612f79…, created 2026-12-26 because Pages' own token reported to a site the account could not see). */
export const SITE_TOKENS = Object.freeze({
	'feybon.com': '232a3717464f4bb7882b7041dd26bba3',
	'feybon.studio': '06e6f4cca8654b07ad0bc4c2d3791137',
});

/** The loader's source. It runs in <head>, before any other beacon can, and sets `window.__cfBeacon`, which every copy
 *  of Cloudflare's beacon merges OVER its own config (`Object.assign({}, config, window.__cfBeacon)`); the first copy
 *  to run then sets `load: "single"`, and any later copy returns at once. Cloudflare Pages injects its own copy into
 *  the Studio's pages while its Pages Web Analytics setting is on (`spa: 2`, the same pinned file), so:
 *  - on a counted hostname, for a person: `{token, spa: false}`, then the pinned beacon. Whichever copy runs first
 *    counts the visit once, with our token and our `spa`;
 *  - anywhere else, or in an automated browser: `{load: "single"}`, so no copy counts. Our own live checks run headless
 *    Chromium against production after every deploy; `navigator.webdriver` is how the Studio already tells them apart.
 *  Plain ES5, so it parses in every browser the old-browser guide still reaches. PURE. */
export function loaderSource(tokens = SITE_TOKENS) {
	const pick = Object.entries(tokens)
		.map(([host, token]) => `h===${JSON.stringify(host)}?${JSON.stringify(token)}:`)
		.join('');
	return (
		`(function(){var h=location.hostname,t=${pick}"";` +
		'if(!t||navigator.webdriver){window.__cfBeacon={load:"single"};return}' +
		'window.__cfBeacon={token:t,spa:false};' +
		`var s=document.createElement("script");s.src=${JSON.stringify(BEACON_SRC)};s.integrity=${JSON.stringify(BEACON_SRI)};s.crossOrigin="anonymous";` +
		's.setAttribute("data-cf-beacon",JSON.stringify({token:t,spa:false}));document.head.appendChild(s)})()'
	);
}

/** The element this step writes. The `data-` attribute marks it, so a re-run finds it. */
export const LOADER_TAG = `<script data-feybon-analytics>${loaderSource()}</script>`;
const LOADER_RE = /<script data-feybon-analytics>[^<]*<\/script>/g;
const REDIRECT_RE = /<meta http-equiv="refresh"/i;

/** The page with exactly one current loader at the end of its <head>; a redirect stub, or a page without a <head>,
 *  comes back as it was. PURE. */
export function withLoader(html) {
	if (REDIRECT_RE.test(html)) return html;
	const clean = html.replace(LOADER_RE, '');
	const at = clean.search(/<\/head>/i);
	if (at < 0) return html;
	return clean.slice(0, at) + LOADER_TAG + clean.slice(at);
}

/** The source of every loader on the page, current or not. PURE. */
export const loadersIn = (html) => (html.match(LOADER_RE) ?? []).map((tag) => tag.slice(tag.indexOf('>') + 1, tag.lastIndexOf('<')));

/** How many loaders the page carries, whether one is the current loader, and whether the page should carry one. PURE. */
export function loaderState(html) {
	return { count: (html.match(LOADER_RE) ?? []).length, current: html.includes(LOADER_TAG), wanted: !REDIRECT_RE.test(html) && /<\/head>/i.test(html) };
}

/** Whether a built file (a path relative to the dist root, `/`-separated) is a page this step covers: HTML outside
 *  `_astro/` and the engine tree `playground/v/`. PURE. */
export const isPage = (rel) => rel.endsWith('.html') && !rel.startsWith('_astro/') && !rel.startsWith('playground/v/');

/** Every built page this step covers. */
export function pages(dist) {
	const out = [];
	(function walk(rel) {
		for (const e of fs.readdirSync(path.join(dist, rel), { withFileTypes: true })) {
			const r = rel ? `${rel}/${e.name}` : e.name;
			if (e.isDirectory()) walk(r);
			else if (isPage(r)) out.push(path.join(dist, r));
		}
	})('');
	return out;
}

function main() {
	const dist = process.argv.find((a) => a.startsWith('--dist='))?.slice('--dist='.length) ?? path.join(HERE, '..', 'dist');
	const check = process.argv.includes('--check');
	let written = 0;
	let skipped = 0;
	const errors = [];
	for (const file of pages(dist)) {
		const html = fs.readFileSync(file, 'utf8');
		const { count, current, wanted } = loaderState(html);
		if (check) {
			// A page a later step added or rewrote: it would go uncounted, or count twice.
			if (wanted && (count !== 1 || !current)) errors.push(`${path.relative(dist, file)}: ${count} loader(s), ${current ? 'current' : 'none current'} (want exactly one current)`);
			else if (!wanted && count) errors.push(`${path.relative(dist, file)}: a redirect stub carries a loader, so its visit would count twice`);
		} else {
			const next = withLoader(html);
			if (next !== html) fs.writeFileSync(file, next);
		}
		if (wanted) written++;
		else skipped++;
	}
	if (errors.length) {
		console.error(`web-analytics: ${errors.length} problem(s); run node scripts/web-analytics.mjs after the step that changed them\n  ${errors.join('\n  ')}`);
		process.exit(1);
	}
	console.log(`web-analytics: ${check ? 'verified' : 'wrote'} the beacon loader on ${written} page(s); ${skipped} left without it (redirect stubs, or no <head>).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
