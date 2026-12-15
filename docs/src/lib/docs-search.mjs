// THE DOCS SITE'S SEARCH, on MiniSearch (S4 of the search-engine plan, #4118; the pick and its numbers:
// engineering/decisions/2026-12-12-search-library-bakeoff.md). It replaced Pagefind behind ⌘K.
//
// One index of every page that carries `data-pagefind-body` (Starlight sets it on each docs page; our own layouts set
// it on theirs), built after `astro build` by scripts/build-search-index.mjs and fetched once, on ⌘K's first query.
// These settings are shared by the builder (Node) and the menu (the browser), so the two cannot disagree.
//
// The attribute keeps Pagefind's name because Starlight writes it: it now means "this page belongs in site search".

/** Where the built index lives, under the site root. */
export const DOCS_INDEX_PATH = 'search/docs-index.json';

/** Bumped when the fields or the extraction change; the menu ignores an index from another version. */
export const DOCS_SEARCH_VERSION = 1;

/** One edit, two from eight letters: the Studio's budget. A word is a prefix from three letters, and the word being
 *  typed (the last) from two, so "wa" already shows "waterfall". A two-letter prefix in the middle of a query ("of",
 *  "in") only adds noise: allowing it cost half a point on the graded set. */
const fuzzy = (term) => (term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0);
const prefix = (term, i, terms) => term.length >= 3 || (term.length === 2 && i === terms.length - 1);

// MiniSearch's own word split (SPACE_OR_PUNCTUATION), plus each hyphenated word joined: a page about `front-matter`
// is also found by "frontmatter", which is how people type it.
const SPLIT = /[\n\r\p{Z}\p{P}]+/u;
const tokenize = (text) => {
	const words = text.split(SPLIT);
	for (const m of text.matchAll(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+/gu)) words.push(m[0].replace(/-/g, ''));
	return words;
};

export const DOCS_SEARCH_OPTIONS = {
	fields: ['title', 'headings', 'body'],
	tokenize,
	// What a result row shows: the page, its URL, its headings (the matched one is the row's second line) and its lead.
	storeFields: ['title', 'url', 'headings', 'lead'],
	idField: 'id',
	searchOptions: {
		boost: { title: 3, headings: 2, body: 1 },
		prefix,
		fuzzy,
		// A one-letter word ("a", "x") matches nearly every page and ranks none: dropped from the query.
		processTerm: (term) => (term.length < 2 ? null : term.toLowerCase()),
	},
};

/** Headings are stored joined by this, so the menu can split them back. */
export const HEADING_JOIN = ' · ';

/**
 * The line a result row shows under its title: the first heading holding a matched word, else the page's lead.
 * @param {{ headings?: string, lead?: string }} hit
 * @param {string[]} terms
 */
export function resultLine(hit, terms) {
	const words = terms.map((t) => t.toLowerCase());
	const heading = (hit.headings ?? '').split(HEADING_JOIN).find((h) => words.some((w) => h.toLowerCase().includes(w)));
	return heading || hit.lead || '';
}
