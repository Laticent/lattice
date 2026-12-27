// The release pages (/releases/<version>/) — one page per curated notes file,
// release-notes/<version>.md at the repo root. That file is the only source: the site reads it
// at build time and keeps no copy, so a new notes file gets its page with no code change.
//
// The same file is the GitHub Release body (tools/release.js releaseNotes()), so its images
// point at raw.githubusercontent.com. On our own site `renderNotes` swaps each one for the copy
// the site build emits under /_astro/, on the rendered tree, and fails the build on any image it
// cannot swap: the page never hotlinks GitHub.
//
// Node-only (fs). Read by pages/releases/[version].astro, the footers and release-notes.test.ts.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeSourceText } from '../../../lib/core/slide-boundaries.mjs';
import { renderCatalogMarkdown } from './catalog.mjs';

/** The notes folder, from the docs package root. From cwd, not import.meta.url: Astro bundles the
 *  page and this module into dist/, where import.meta.url no longer points into the repo (the
 *  pattern CatalogLayout and index.astro use). The build, the scripts and vitest all run in docs/. */
export const NOTES_DIR = join(process.cwd(), '..', 'release-notes');

const NOTES_FILE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?\.md$/;

/** Semver order, newest first. A pre-release sorts below its release (1.1.0-rc.1 < 1.1.0). */
export function compareVersions(a, b) {
	const pa = a.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
	const pb = b.match(/^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/);
	for (let i = 1; i <= 3; i++) {
		const d = Number(pb[i]) - Number(pa[i]);
		if (d) return d;
	}
	if (!pa[4] !== !pb[4]) return pa[4] ? 1 : -1;
	return (pb[4] ?? '').localeCompare(pa[4] ?? '', 'en', { numeric: true });
}

/** Every version with a notes file, newest first. */
export function listVersions(dir = NOTES_DIR) {
	return readdirSync(dir)
		.filter((f) => NOTES_FILE.test(f))
		.map((f) => f.slice(0, -3))
		.sort(compareVersions);
}

/** The version the footer's "What's new" opens: the newest release, else the newest pre-release. */
export function latestVersion(dir = NOTES_DIR) {
	const all = listVersions(dir);
	return all.find((v) => !v.includes('-')) ?? all[0];
}

/** The route of one version's page, relative to the site base. */
export const releasePath = (version) => `releases/${version}/`;

/**
 * One notes file, split for the page: its H1 (the page title, drawn in the hero), the body
 * without that line, and the first paragraph of plain text after the title and tagline (the
 * meta description).
 */
export function readNotes(version, dir = NOTES_DIR) {
	return parseNotes(readFileSync(join(dir, `${version}.md`), 'utf8'));
}

export function parseNotes(source) {
	const text = normalizeSourceText(source);
	const h1 = text.match(/^# (.+)$/m);
	if (!h1) throw new Error('release notes: the file has no "# " title line');
	const body = text.replace(h1[0], '').replace(/^\n+/, '');
	const paragraphs = body.split(/\n{2,}/).map((p) => p.trim());
	const prose = paragraphs.find((p) => /^[A-Za-z]/.test(p)) ?? '';
	const summary = prose
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/[*_`]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	return { title: h1[1].trim(), body, summary };
}

const RAW_NOTES = /^https:\/\/raw\.githubusercontent\.com\/Laticent\/feybon\/[^/]+\/release-notes\/(.+)$/;
const SITE = /^https:\/\/feybon\.com\//;

/**
 * A rehype step that fits the rendered notes to our own site.
 *   assets   { 'assets/x.webp': { src, width, height } } — the site's emitted copy of each file
 *            under release-notes/ (import.meta.glob in the page)
 *   url      (path) => the base-joined site URL
 * Images: a raw.githubusercontent.com link to a notes file becomes the site's copy, with its
 * intrinsic size (no layout shift); the first image is the page's largest paint, so it loads
 * eagerly at high priority. Any other image fails the build.
 * Links: https://feybon.com/<path> becomes a site-relative link, so a preview build stays on itself.
 */
export function rehypeLocalizeNotes({ assets, url }) {
	return () => (tree) => {
		let first = true;
		const walk = (node) => {
			if (node.type === 'element' && node.tagName === 'img') {
				const src = String(node.properties.src ?? '');
				const m = src.match(RAW_NOTES);
				const asset = m && assets[m[1]];
				if (!asset) throw new Error(`release notes: image ${src} is not a file under release-notes/ the site can serve (expected https://raw.githubusercontent.com/Laticent/feybon/<ref>/release-notes/<file>)`);
				Object.assign(node.properties, { src: asset.src, width: asset.width, height: asset.height, decoding: 'async' });
				if (first) node.properties.fetchPriority = 'high';
				else node.properties.loading = 'lazy';
				first = false;
			}
			if (node.type === 'element' && node.tagName === 'a' && SITE.test(String(node.properties.href ?? ''))) {
				node.properties.href = url(String(node.properties.href).replace(SITE, ''));
			}
			for (const child of node.children ?? []) walk(child);
		};
		walk(tree);
	};
}

/** Render a notes body for the site: the catalog's Markdown, fitted by `rehypeLocalizeNotes`. */
export const renderNotes = (body, { assets, url }) => renderCatalogMarkdown(body, { rehypePlugins: [rehypeLocalizeNotes({ assets, url })] });
