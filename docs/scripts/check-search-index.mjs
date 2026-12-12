// Search-index gate: fails when the built site's Pagefind index is empty, truncated or short of pages.
//
// Why this exists: studio-smoke run 47620208027 served an empty `/pagefind/pagefind-entry.json`
// ("Unexpected end of JSON input"), once in 305 runs. The webServer built the site with its log
// thrown away (`stdout: 'ignore'` in playwright.config.ts), so nobody could tell a site that BUILT an
// empty index from one that SERVED it empty. studio-smoke now builds in its own step and runs this
// right after it, against the file on disk: a failure here means the build, not the server. The docs
// deploy (docs.yml) runs it too, after `astro build`, so a broken index never reaches the live site.
//
// THE EXPECTED COUNT IS THE BUILT PAGES, NOT A FIXED NUMBER. Pagefind indexes only the pages that carry
// `data-pagefind-body` once any page does, so every built page with that attribute must be in the index.
// The check counts them in dist/ and fails when `languages.en.page_count` is lower. A fixed floor alone
// would pass a site that grew to 189 pages and then lost three.
//
// SEARCH_INDEX_FLOOR is the backstop: the built count can only fall if a shell drops the attribute, and
// then the floor still catches it. It is the one copy of that floor; site-search.spec.ts imports it, and
// its header says how 186 was counted.
//
// Standalone: `node scripts/check-search-index.mjs` (needs a built dist/).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SEARCH_INDEX_FLOOR = 186;

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DIST = path.join(HERE, '..', 'dist');
export const entryPath = (dist = DIST) => path.join(dist, 'pagefind', 'pagefind-entry.json');

// The attribute on a tag, not the words in prose: a code sample shows `&lt;main data-pagefind-body>`.
// Script bodies and comments go first: a tag written there is text to Pagefind, not an element.
const PAGEFIND_BODY = /<[a-zA-Z][^>]*\sdata-pagefind-body(?=[\s=/>])/;
const NOT_MARKUP = /<!--[\s\S]*?--!?>|(<script\b[^>]*>)[\s\S]*?<\/script\b[^>]*>/gi;

/** True when one page's HTML marks an element `data-pagefind-body`. Pure. */
export const hasPagefindBody = (html) => PAGEFIND_BODY.test(html.replace(NOT_MARKUP, '$1'));

/** Counts the built pages Pagefind must index: every .html under `dist` that carries the attribute. */
export function countIndexablePages(dist = DIST) {
	let n = 0;
	for (const e of fs.readdirSync(dist, { withFileTypes: true, recursive: true })) {
		if (!e.isFile() || !e.name.endsWith('.html')) continue;
		const file = path.join(e.parentPath, e.name);
		if (path.relative(dist, file).split(path.sep)[0] === 'pagefind') continue;
		if (hasPagefindBody(fs.readFileSync(file, 'utf8'))) n++;
	}
	return n;
}

/**
 * Checks the text of pagefind-entry.json. Pure: returns `{ ok, pages, problem }`.
 * @param {string | null} text  the file's contents, or null when it is missing
 * @param {{ built?: number, floor?: number }} [opts]  built: pages in dist/ that carry data-pagefind-body
 */
export function checkSearchIndex(text, { built = 0, floor = SEARCH_INDEX_FLOOR } = {}) {
	if (text === null) return { ok: false, pages: 0, problem: 'the search index was not built: pagefind-entry.json is missing' };
	if (text.trim() === '') return { ok: false, pages: 0, problem: 'the search index built empty: pagefind-entry.json has 0 bytes' };
	let entry;
	try {
		entry = JSON.parse(text);
	} catch (e) {
		return { ok: false, pages: 0, problem: `the search index built empty or truncated: pagefind-entry.json does not parse (${e.message})` };
	}
	const pages = entry?.languages?.en?.page_count;
	if (pages === undefined) return { ok: false, pages: 0, problem: 'the search index built empty: pagefind-entry.json has no languages.en.page_count' };
	if (typeof pages !== 'number') return { ok: false, pages: 0, problem: `pagefind-entry.json's languages.en.page_count is ${JSON.stringify(pages)}, not a number` };
	if (pages < built) return { ok: false, pages, problem: `the search index lost pages: ${pages} indexed, but ${built} built pages carry data-pagefind-body` };
	if (pages < floor) return { ok: false, pages, problem: `the search index lost pages: ${pages} indexed, the floor is ${floor} (a shell dropped data-pagefind-body)` };
	return { ok: true, pages, problem: null };
}

/** Reads a built site and checks its index against its own pages. Returns checkSearchIndex's result plus `built`. */
export function checkBuiltSite(dist = DIST, floor = SEARCH_INDEX_FLOOR) {
	const file = entryPath(dist);
	const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
	const built = fs.existsSync(dist) ? countIndexablePages(dist) : 0;
	return { ...checkSearchIndex(text, { built, floor }), built };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const { ok, pages, built, problem } = checkBuiltSite();
	if (!ok) {
		console.error(`check-search-index: ${problem}\n  file: ${path.relative(process.cwd(), entryPath())}`);
		process.exit(1);
	}
	console.log(`check-search-index: ${pages} pages indexed, ${built} built pages carry data-pagefind-body (floor ${SEARCH_INDEX_FLOOR})`);
}
