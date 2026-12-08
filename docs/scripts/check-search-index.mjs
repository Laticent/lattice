// Search-index gate: fails when the built site's Pagefind index is empty, truncated or short of pages.
//
// Why this exists: studio-smoke run 47620208027 served an empty `/pagefind/pagefind-entry.json`
// ("Unexpected end of JSON input"), once in 305 runs. The webServer built the site with its log
// thrown away (`stdout: 'ignore'` in playwright.config.ts), so nobody could tell a site that BUILT an
// empty index from one that SERVED it empty. studio-smoke now builds in its own step and runs this
// right after it, against the file on disk: a failure here means the build, not the server.
//
// SEARCH_INDEX_FLOOR is the one copy of the page floor. site-search.spec.ts imports it; its header
// says how 186 was counted.
//
// Standalone: `node scripts/check-search-index.mjs` (needs a built dist/).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SEARCH_INDEX_FLOOR = 186;

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ENTRY = path.join(HERE, '..', 'dist', 'pagefind', 'pagefind-entry.json');

/**
 * Checks the text of pagefind-entry.json. Pure: returns `{ ok, pages, problem }`.
 * @param {string | null} text  the file's contents, or null when it is missing
 */
export function checkSearchIndex(text, floor = SEARCH_INDEX_FLOOR) {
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
	if (pages < floor) return { ok: false, pages, problem: `the search index lost pages: ${pages} indexed, the floor is ${floor} (a shell dropped data-pagefind-body)` };
	return { ok: true, pages, problem: null };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const text = fs.existsSync(ENTRY) ? fs.readFileSync(ENTRY, 'utf8') : null;
	const { ok, pages, problem } = checkSearchIndex(text);
	if (!ok) {
		console.error(`check-search-index: ${problem}\n  file: ${path.relative(process.cwd(), ENTRY)}`);
		process.exit(1);
	}
	console.log(`check-search-index: ${pages} pages indexed (floor ${SEARCH_INDEX_FLOOR})`);
}
