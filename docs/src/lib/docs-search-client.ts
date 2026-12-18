// The docs ⌘K's search: fetch the built index once (scripts/build-search-index.mjs), load it, and answer queries. Loaded
// by CommandMenu.tsx when the menu opens, so MiniSearch never weighs on a page whose visitor does not search.
import MiniSearch from 'minisearch';
import { joinBase } from './base-url.mjs';
import { DOCS_SEARCH_OPTIONS, DOCS_SEARCH_VERSION, resultLine } from './docs-search.mjs';

export type DocHit = { id: string; title: string; url: string; line: string };

type Stored = { title: string; url: string; headings: string; lead: string };

export type DocsSearch = { search(q: string, limit?: number): DocHit[] };

/** Load the index at `url`. Rejects when it is missing, from another version or does not parse; ⌘K then shows its
 *  pages and commands without document results, as it did before an index existed (dev). */
export async function loadDocsSearch(url: string, fetcher: typeof fetch = fetch, base: string = import.meta.env?.BASE_URL ?? '/'): Promise<DocsSearch> {
	const res = await fetcher(url);
	if (!res.ok) throw new Error(`search index: HTTP ${res.status}`);
	const saved = (await res.json()) as { version?: number; index?: unknown };
	if (saved.version !== DOCS_SEARCH_VERSION || !saved.index) throw new Error('search index: another version');
	const ms = MiniSearch.loadJS<Stored>(saved.index as Parameters<typeof MiniSearch.loadJS>[0], DOCS_SEARCH_OPTIONS);
	return {
		search(q, limit = 6) {
			if (q.trim().length < 2) return [];
			return ms
				.search(q)
				.slice(0, limit)
				.map((r) => {
					const s = r as unknown as Stored & { id: string; terms: string[] };
					// The index stores site routes; the site may be served under a base path.
					return { id: String(s.id), title: s.title, url: joinBase(base, s.url.replace(/^\//, '')), line: resultLine(s, s.terms) };
				});
		},
	};
}
