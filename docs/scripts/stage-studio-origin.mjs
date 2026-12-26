#!/usr/bin/env node
// Stage the built site for the Studio's own origin, https://feybon.studio (#4223, owner decision 2).
//
// The site builds once (`npm run build` → docs/dist), and GitHub Pages serves that tree at https://feybon.com. The Studio's
// Cloudflare Pages project serves the SAME tree, staged here into docs/.studio-origin/dist with four changes:
//   1. `/index.html` is the Studio page (a byte copy of studio/index.html, so the CSP's script hashes still hold).
//   2. Every other page 301s to the same path on https://feybon.com (`_redirects`), and `/studio/` 301s to `/`. Every
//      other file stays, the engine tree's HTML frames included: the Studio loads its runtime, palettes, fonts, chunks and samples by root-absolute paths.
//      Pages the Studio itself needs stay too: the service worker's offline fallback and the 404 page.
//   3. `_headers` keeps every cache and CORS rule of docs/public/_headers and drops only the `noindex` rule, which is
//      there for the PR previews.
//   4. The web manifest opens the app at `/`, and its Docs shortcut opens https://feybon.com.
//
//   node docs/scripts/stage-studio-origin.mjs [--dist docs/dist] [--out docs/.studio-origin/dist]
//
// .github/workflows/studio-publish.yml runs it after the build and deploys --out.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** The web manifest for the Studio's origin: open at `/`, the Docs shortcut on feybon.com. PURE. */
export function studioManifest(manifest) {
	const m = structuredClone(manifest);
	m.start_url = '/';
	m.scope = '/';
	m.shortcuts = (m.shortcuts ?? []).map((s) => {
		const url = String(s.url);
		if (url.startsWith('/studio/')) return { ...s, url: `/${url.slice('/studio/'.length)}` };
		return { ...s, url: `${SITE_ORIGIN}${url}` };
	});
	return m;
}

function walk(root, dir = '', out = []) {
	for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
		const rel = dir ? `${dir}/${e.name}` : e.name;
		if (e.isDirectory()) walk(root, rel, out);
		else out.push(rel);
	}
	return out;
}

export function stage(dist, out) {
	if (!fs.existsSync(path.join(dist, 'studio/index.html'))) throw new Error(`${dist}/studio/index.html is missing: build the site first`);
	fs.rmSync(out, { recursive: true, force: true });
	fs.cpSync(dist, out, { recursive: true });
	const files = walk(out);
	for (const f of files) {
		if ((isPage(f) && !KEEP_PAGES.has(f)) || DROP_FILES.test(f)) fs.rmSync(path.join(out, f));
	}
	fs.writeFileSync(path.join(out, 'robots.txt'), STUDIO_ROBOTS);
	fs.copyFileSync(path.join(dist, 'studio/index.html'), path.join(out, 'index.html'));
	const redirects = redirectLines(files);
	fs.writeFileSync(path.join(out, '_redirects'), `${redirects.join('\n')}\n`);
	fs.writeFileSync(path.join(out, '_headers'), `${studioHeaders(fs.readFileSync(path.join(dist, '_headers'), 'utf8'))}\n`);
	const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'site.webmanifest'), 'utf8'));
	fs.writeFileSync(path.join(out, 'site.webmanifest'), `${JSON.stringify(studioManifest(manifest), null, 2)}\n`);
	return { redirects: redirects.length, files: files.length };
}

function flag(argv, name, dflt) {
	const i = argv.indexOf(name);
	return i >= 0 ? argv[i + 1] : dflt;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const argv = process.argv.slice(2);
	const dist = path.resolve(flag(argv, '--dist', path.join(HERE, '../dist')));
	const out = path.resolve(flag(argv, '--out', path.join(HERE, '../.studio-origin/dist')));
	const { redirects, files } = stage(dist, out);
	console.log(`stage-studio-origin: ${files} files staged into ${path.relative(process.cwd(), out)}, ${redirects} redirects`);
}
