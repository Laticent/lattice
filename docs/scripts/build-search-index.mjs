// Post-build step: the docs site's search index (S4 of the search-engine plan, #4118). ⌘K fetches it on its first
// query (src/lib/docs-search.mjs holds the settings both sides share; CommandMenu.tsx is the menu).
//
// WHICH PAGES. Every built page that marks an element `data-pagefind-body`: Starlight's docs pages and our own
// layouts (components, catalog hubs, Learn pages, Features, Comparison). scripts/check-search-index.mjs counts the
// same pages and fails when the index holds fewer.
//
// WHAT TEXT. That element's text, less what is interface rather than content: md-twins.mjs's DROP list (scripts,
// buttons, navigation, the table of contents, hidden and screen-reader-only furniture, `data-pagefind-ignore`).
// The title is the page's <h1>, else its <title> before " | Lattice". Headings are its <h2> and <h3>; the lead is
// its meta description.
//
// Runs after `astro build` and before csp.mjs. Standalone: `node scripts/build-search-index.mjs` (needs dist/).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromHtml } from 'hast-util-from-html';
import { select, selectAll } from 'hast-util-select';
import MiniSearch from 'minisearch';
import { DOCS_INDEX_PATH, DOCS_SEARCH_OPTIONS, DOCS_SEARCH_VERSION, HEADING_JOIN } from '../src/lib/docs-search.mjs';
import { DROP, routes } from './md-twins.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DIST = path.join(HERE, '..', 'dist');

const BLOCK = new Set(['p', 'div', 'section', 'article', 'li', 'ul', 'ol', 'table', 'tr', 'td', 'th', 'pre', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dt', 'dd', 'figcaption', 'br', 'hr', 'aside', 'header', 'footer', 'main', 'details', 'summary']);

/** An element's text, with a space wherever a block ends, so "Title" and "Body" never fuse into "TitleBody". */
function text(node) {
	if (node.type === 'text') return node.value;
	if (node.type !== 'element' && node.type !== 'root') return '';
	const inner = (node.children ?? []).map(text).join('');
	return node.type === 'element' && BLOCK.has(node.tagName) ? ` ${inner} ` : inner;
}
const squash = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * One built page as a search document, or null when it is not in site search. Pure.
 * @param {string} html
 * @param {string} route  the page's path, `/guides/cli/`
 */
export function pageSearchDoc(html, route) {
	const tree = fromHtml(html);
	const body = select('[data-pagefind-body]', tree);
	if (!body) return null;
	for (const sel of DROP) for (const node of selectAll(sel, body)) Object.assign(node, { type: 'comment', value: '', children: [] });
	const h1 = select('h1', body);
	const titleTag = select('title', tree);
	const title = squash(h1 ? text(h1) : titleTag ? text(titleTag).replace(/\s*\|\s*Lattice\s*$/, '') : route);
	const headings = selectAll('h2, h3', body)
		.map((h) => squash(text(h)))
		.filter(Boolean);
	if (h1) Object.assign(h1, { type: 'comment', value: '', children: [] });
	for (const h of selectAll('h2, h3', body)) Object.assign(h, { type: 'comment', value: '', children: [] });
	const lead = squash(String(select('meta[name="description"]', tree)?.properties?.content ?? ''));
	return { id: route, url: route, title, headings: headings.join(HEADING_JOIN), lead, body: squash(text(body)) };
}

/** Every page in site search under `dist`, as search documents. */
export function siteSearchDocs(dist = DIST) {
	const docs = [];
	for (const { file, route } of routes(dist)) {
		const doc = pageSearchDoc(fs.readFileSync(file, 'utf8'), route);
		if (doc) docs.push(doc);
	}
	return docs;
}

/** The saved index for `docs`: what ⌘K fetches. */
export function buildSearchIndex(docs) {
	const ms = new MiniSearch(DOCS_SEARCH_OPTIONS);
	ms.addAll(docs);
	return { version: DOCS_SEARCH_VERSION, pages: docs.length, index: ms.toJSON() };
}

function main() {
	const docs = siteSearchDocs(DIST);
	const out = path.join(DIST, DOCS_INDEX_PATH);
	fs.mkdirSync(path.dirname(out), { recursive: true });
	const json = JSON.stringify(buildSearchIndex(docs));
	fs.writeFileSync(out, json);
	console.log(`build-search-index: ${docs.length} page(s), ${Math.round(json.length / 1024)} KB at ${DOCS_INDEX_PATH}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
