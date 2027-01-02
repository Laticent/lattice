#!/usr/bin/env node
// Stage the built site for the Studio's own origin, https://feybon.studio (#4223, owner decision 2).
//
// The site builds once (`npm run build` → docs/dist), and GitHub Pages serves that tree at https://feybon.com. The Studio's
// Cloudflare Pages project serves the SAME tree, staged here into docs/.studio-origin/dist with four changes:
//   1. `/index.html` is the Studio page: studio/index.html with only the manifest link added (no script changes, so the
//      CSP's script hashes still hold). The site's build links no manifest; the Studio's origin is the one installable app.
//   2. Every other page 301s to the same path on https://feybon.com (`_redirects`), and `/studio/` 301s to `/`. Every
//      other file stays, the engine tree's HTML frames included: the Studio loads its runtime, palettes, fonts, chunks and samples by root-absolute paths.
//      Pages the Studio itself needs stay too: the service worker's offline fallback and the 404 page.
//   3. `_headers` keeps every cache and CORS rule of docs/public/_headers and drops only the `noindex` rule, which is
//      there for the PR previews.
//   4. The web manifest opens the app at `/` and keeps only the Studio's shortcuts. The pages kept here link it.
//
// THE TEST ADDRESS. `--test` stages the same build for https://test.feybon.studio, where every push to main goes;
// feybon.studio changes only with a release (engineering/decisions/2027-01-01-app-updates.md §2). Nothing is built
// differently, so what we try there is what ships. Staging alone marks it: a "Test" label on the logo, its own title and
// app name, `+test` in the version (Settings and every report read it), its own address in the content policy, and no
// search engines.
//
//   node docs/scripts/stage-studio-origin.mjs [--test] [--dist docs/dist] [--public docs/public] [--out docs/.studio-origin/dist]
//   node docs/scripts/stage-studio-origin.mjs --check-frozen [--dist docs/dist] [--public docs/public]   (the guard alone)
//
// .github/actions/publish-studio runs it after the build and deploys --out.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walk, writeSiteFiles } from './site-files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SITE_ORIGIN = 'https://feybon.com';

/** Pages the Studio's own origin keeps (the Studio itself moves to /index.html): its offline fallback, the 404 page,
 *  and the gift page, which must store its key in the Studio's own storage (src/pages/gift.astro). */
export const KEEP_PAGES = new Set(['offline/index.html', '404.html', 'gift/index.html']);

/** True for a site page: an `index.html` outside the hashed engine tree, whose sandbox and capture frames are HTML files
 *  the Studio loads by path (`playground/v/<hash>/…`). PURE. */
export function isPage(f) {
	return (f === 'index.html' || f.endsWith('/index.html')) && !f.startsWith('playground/v/');
}

/** The `_redirects` lines for a list of built files (paths relative to the dist root, `/`-separated). PURE. */
export function redirectLines(files) {
	const lines = ['/studio/ / 301', '/studio / 301'];
	for (const f of [...files].sort()) {
		if (!isPage(f) || KEEP_PAGES.has(f) || f === 'index.html' || f === 'studio/index.html') continue;
		const route = `/${f.slice(0, -'index.html'.length)}`;
		// Both forms: without the slash, the page is gone from this origin, so Pages would answer 404.
		lines.push(`${route} ${SITE_ORIGIN}${route} 301`, `${route.slice(0, -1)} ${SITE_ORIGIN}${route} 301`);
	}
	return lines;
}

/** `lines` without the comment paragraph that opens with `head`: it runs to the next line that is not a comment. */
function dropParagraph(lines, head) {
	const i = lines.findIndex((l) => head.test(l));
	if (i < 0) return lines;
	let j = i;
	while (j < lines.length && lines[j].startsWith('#')) j++;
	return [...lines.slice(0, i), ...lines.slice(j)];
}

/** Site-only files the Studio's origin does not serve: GitHub Pages' domain file and feybon.com's sitemaps. */
export const DROP_FILES = /^(?:CNAME|sitemap-[\w-]+\.xml)$/;

/** The test Studio's addresses: its own, and the one Cloudflare gives the project's `test` branch. */
export const TEST_ORIGINS = Object.freeze(['https://test.feybon.studio', 'https://test.feybon-studio.pages.dev']);
export const TEST_NAME = 'Feybon Test';

const POLICY_RE = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/g;
/** A page's content policy with the test addresses beside feybon.studio's. `'self'` covers them, except in Firefox inside a
 *  sandboxed frame, which matches only a named origin (csp.mjs). PURE. */
export const withTestOrigins = (html) => html.replace(POLICY_RE, (meta) => meta.replace(/https:\/\/feybon\.studio(?=[ ;"])/g, (o) => `${o} ${TEST_ORIGINS.join(' ')}`));

/** The label sits on the logo's corner, over nothing, so no screen has less room than the real Studio. Both drawings of the
 *  bar (the first paint and the app) have this link, by this name. */
const TEST_STYLE = `<style>a[aria-label="Feybon — home"]{position:relative}a[aria-label="Feybon — home"]::after{content:"Test";position:absolute;left:50%;bottom:-3px;transform:translateX(-50%);padding:0 4px;border-radius:4px;background:#8a1c1c;color:#fff;font:700 10px/13px system-ui,sans-serif;pointer-events:none}</style>`;

/** The Studio page marked as the test version. Every mark must land, or staging stops: an unmarked test page looks like the
 *  real one. PURE. */
export function asTestPage(html) {
	const swap = (text, re, to, what) => {
		if ((text.match(re) ?? []).length !== 1) throw new Error(`the Studio page has no single ${what} to mark as the test version`);
		return text.replace(re, to);
	};
	if (!html.includes('aria-label="Feybon — home"')) throw new Error('the Studio page has no logo link named "Feybon — home" to put the Test label on');
	let out = swap(html, /<title>[^<]*<\/title>/g, `<title>${TEST_NAME}</title>`, '<title>');
	out = swap(out, /(<meta name="feybon-build" content="\d+\.\d+\.\d+[^\s"]*)/g, '$1+test', 'build tag');
	return swap(out, /<\/head>/g, `<meta name="robots" content="noindex">${TEST_STYLE}</head>`, '</head>');
}

/** feybon.studio's robots.txt: crawl everything; the sitemaps are feybon.com's. */
export const STUDIO_ROBOTS = 'User-agent: *\nAllow: /\n';

/** docs/public/_headers without its `noindex` rule (the `/*` block that sets X-Robots-Tag). PURE. */
export function studioHeaders(text) {
	const out = [];
	const lines = text.split('\n');
	for (let i = 0; i < lines.length; i++) {
		if (lines[i] === '/*' && /^\s+X-Robots-Tag:\s*noindex\s*$/i.test(lines[i + 1] ?? '')) {
			i++;
			continue;
		}
		out.push(lines[i]);
	}
	return [
		'# The Studio\'s own origin, https://feybon.studio: docs/public/_headers without its noindex rule, which keeps the PR',
		'# previews out of search results. Written by docs/scripts/stage-studio-origin.mjs.',
		...dropParagraph(out, /^# Keep every preview out of search results/),
	].join('\n');
}

/** The link the site's build leaves out (src/components/site/PwaHead.astro): the Studio's origin is the one installable app. */
export const MANIFEST_LINK = '<link rel="manifest" href="/site.webmanifest" />';

/** A page with the manifest link added before its apple-touch-icon link (PwaHead's head tags). A page without them (the
 *  bare offline fallback) stays as it is, unless `required`. PURE. */
export function withManifestLink(html, { required = false } = {}) {
	if (html.includes('rel="manifest"')) return html;
	const at = html.indexOf('<link rel="apple-touch-icon"');
	if (at < 0 && !required) return html;
	if (at < 0) throw new Error('the Studio page has no apple-touch-icon link to put the manifest link beside');
	return html.slice(0, at) + MANIFEST_LINK + html.slice(at);
}

/** The web manifest for the Studio's origin: open at `/`, Studio shortcuts only. A shortcut to feybon.com would be out
 *  of the manifest's scope, which browsers ignore (Chromium: "property 'url' ignored"). PURE. */
export function studioManifest(manifest) {
	const m = structuredClone(manifest);
	m.start_url = '/';
	m.scope = '/';
	m.shortcuts = (m.shortcuts ?? []).filter((s) => String(s.url).startsWith('/studio/')).map((s) => ({ ...s, url: `/${String(s.url).slice('/studio/'.length)}` }));
	return m;
}

/** The path patterns `_headers` freezes: `immutable`, or a max-age of a day (86,400 s) or more. Pages syntax: `:name` is one path segment, `*` anything. PURE. */
export function immutablePatterns(headersText) {
	const out = [];
	let pattern = null;
	for (const l of headersText.split('\n')) {
		if (!l || l.startsWith('#')) continue;
		if (!/^\s/.test(l)) pattern = l;
		else if (/^\s+Cache-Control:/i.test(l) && /\bimmutable\b|\bmax-age=(\d{6,}|[89]\d{4})\b/i.test(l)) out.push(pattern);
	}
	return out.map(patternRegExp);
}

/** The Cache-Control the Studio's host sends for a path: `immutable` where `_headers` freezes it, `no-cache` on the worker, and
 *  Cloudflare Pages' `max-age=0, must-revalidate` on everything else (read from https://feybon.studio, 2026-12-27). For a local
 *  server that must cache as production does (serve-h2.mjs). PURE. */
export function hostCacheControl(headersText) {
	const frozen = immutablePatterns(headersText);
	return (pathname) => {
		if (frozen.some((re) => re.test(pathname))) return 'public, max-age=31536000, immutable';
		return pathname === '/sw.js' ? 'no-cache' : 'public, max-age=0, must-revalidate';
	};
}

/** A `_headers` path pattern as a RegExp. PURE. */
export function patternRegExp(p) {
	return new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:\w+/g, '[^/]+').replace(/\*/g, '.*')}$`);
}

/** An `/_astro/` name shaped like a content-hashed one: exactly 8 base64url characters after a dot (`name.HASH.ext`) or a
 *  dash (workers and wasm: `name-HASH.ext`), or Expressive Code's 5 after `ec.`. A SHAPE check: it rejects a plain `name.js`
 *  or `some-module.js`, but it cannot recompute Vite's hash, so `deck-searcher.js` (8 letters after a dash) would pass.
 *  Requiring a digit or capital would reject a real all-lowercase hash, about 1 in 1,350 files, so it does not. */
export const HASHED_ASTRO_NAME = /(?:[.-][\w-]{8}|^_astro\/ec\.[a-z0-9]{5})\.[a-z0-9]+$/;

/** Every file `_headers` would freeze for a year that is NOT covered by its content hash: an `/_astro/` name without a
 *  hash, or a `/playground/v/<hash>/` file that is missing from, or differs from, the hash's inputs (sync-playground-assets
 *  writes them to docs/public/playground/v/<hash>/ and hashes exactly those). A file there that a later build step wrote
 *  or rewrote would keep its URL with new bytes, and browsers would hold the old bytes for a year. */
export function frozenUnhashed(dist, publicDir, files, headersText) {
	const frozen = immutablePatterns(headersText);
	const bad = [];
	for (const f of files) {
		if (!frozen.some((re) => re.test(`/${f}`))) continue;
		if (f.startsWith('_astro/')) {
			if (!HASHED_ASTRO_NAME.test(f)) bad.push(`${f}: no content hash in the name`);
			continue;
		}
		if (!f.startsWith('playground/v/')) {
			bad.push(`${f}: frozen, but neither an Astro build file nor a hashed playground file`);
			continue;
		}
		const src = path.join(publicDir, f);
		if (!fs.existsSync(src)) bad.push(`${f}: not among the hash's inputs (written after the hash)`);
		else if (!fs.readFileSync(src).equals(fs.readFileSync(path.join(dist, f)))) bad.push(`${f}: bytes differ from the hash's input`);
	}
	return bad;
}

/** Turn a staged release copy into the test address's: every difference between the two is here. */
function markAsTest(out, dist) {
	const edit = (f, change) => fs.writeFileSync(path.join(out, f), change(fs.readFileSync(path.join(out, f), 'utf8')));
	for (const f of walk(out).filter((n) => n.endsWith('.html'))) edit(f, withTestOrigins);
	edit('index.html', asTestPage);
	edit('site.webmanifest', (json) => `${JSON.stringify({ ...JSON.parse(json), name: TEST_NAME, short_name: TEST_NAME }, null, 2)}\n`);
	// The build's own headers, `noindex` rule included. A crawler must be let in to read it, so robots.txt stays open.
	fs.copyFileSync(path.join(dist, '_headers'), path.join(out, '_headers'));
}

export function stage(dist, out, publicDir = path.join(dist, '../public'), { test = false } = {}) {
	if (!fs.existsSync(path.join(dist, 'studio/index.html'))) throw new Error(`${dist}/studio/index.html is missing: build the site first`);
	fs.rmSync(out, { recursive: true, force: true });
	fs.cpSync(dist, out, { recursive: true });
	const files = walk(out);
	const unhashed = frozenUnhashed(dist, publicDir, files, fs.readFileSync(path.join(dist, '_headers'), 'utf8'));
	if (unhashed.length) {
		throw new Error(`_headers would cache ${unhashed.length} file(s) for a year that their URL's hash does not cover:\n  ${unhashed.slice(0, 20).join('\n  ')}\nNarrow the rule in docs/public/_headers, or hash the file.`);
	}
	for (const f of files) {
		if ((isPage(f) && !KEEP_PAGES.has(f)) || DROP_FILES.test(f)) fs.rmSync(path.join(out, f));
	}
	fs.writeFileSync(path.join(out, 'robots.txt'), STUDIO_ROBOTS);
	fs.writeFileSync(path.join(out, 'index.html'), withManifestLink(fs.readFileSync(path.join(dist, 'studio/index.html'), 'utf8'), { required: true }));
	for (const f of KEEP_PAGES) {
		const file = path.join(out, f);
		if (fs.existsSync(file)) fs.writeFileSync(file, withManifestLink(fs.readFileSync(file, 'utf8')));
	}
	const redirects = redirectLines(files);
	fs.writeFileSync(path.join(out, '_redirects'), `${redirects.join('\n')}\n`);
	fs.writeFileSync(path.join(out, '_headers'), `${studioHeaders(fs.readFileSync(path.join(dist, '_headers'), 'utf8'))}\n`);
	const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'site.webmanifest'), 'utf8'));
	fs.writeFileSync(path.join(out, 'site.webmanifest'), `${JSON.stringify(studioManifest(manifest), null, 2)}\n`);
	if (test) markAsTest(out, dist);
	writeSiteFiles(out);
	return { redirects: redirects.length, files: files.length };
}

export function flag(argv, name, dflt) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : dflt;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const argv = process.argv.slice(2);
	const dist = path.resolve(flag(argv, '--dist', path.join(HERE, '../dist')));
	// `--check-frozen`: only the guard, on the built site, which the PR previews deploy as it is. The docs build runs it last.
	if (argv.includes('--check-frozen')) {
		const publicDir = path.resolve(flag(argv, '--public', path.join(dist, '../public')));
		const bad = frozenUnhashed(dist, publicDir, walk(dist), fs.readFileSync(path.join(dist, '_headers'), 'utf8'));
		if (bad.length) {
			console.error(`stage-studio-origin --check-frozen: _headers would cache ${bad.length} file(s) for a year that their URL's hash does not cover:\n  ${bad.slice(0, 20).join('\n  ')}\nNarrow the rule in docs/public/_headers, or hash the file.`);
			process.exit(1);
		}
		console.log('stage-studio-origin --check-frozen: every file _headers freezes is covered by its URL hash.');
		process.exit(0);
	}
	const out = path.resolve(flag(argv, '--out', path.join(HERE, '../.studio-origin/dist')));
	const test = argv.includes('--test');
	const { redirects, files } = stage(dist, out, path.resolve(flag(argv, '--public', path.join(dist, '../public'))), { test });
	console.log(`stage-studio-origin${test ? ' --test' : ''}: ${files} files staged into ${path.relative(process.cwd(), out)}, ${redirects} redirects`);
}
