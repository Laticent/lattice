import { expect, test } from '@playwright/test';
import { SEARCH_INDEX_FLOOR } from '../scripts/check-search-index.mjs';

// SITE SEARCH INDEXES EVERY DOCUMENTATION PAGE, NOT ONLY STARLIGHT'S.
//
// Pagefind indexes only the pages that carry `data-pagefind-body` once ANY page does, and only
// the Starlight docs did: 61 of 204 pages. "waterfall" returned the timing-track specification,
// not the waterfall layout (docs reader audit, engineering/decisions/2026-12-04-docs-reader-audit.md
// §5.3; #3785 slice 0c). The layout pages (ComponentsLayout), the catalog hubs, Learn pages and
// plugin demos (CatalogLayout), Features and Comparison now mark their <main> too. The 18 library
// demos stay out: each stands alone by design.
//
// SEARCH_INDEX_FLOOR (186) = 61 docs + 81 layout pages + 42 catalog pages + Features + Comparison, as the audit counted. studio-smoke and the
// docs deploy check the built file (scripts/check-search-index.mjs): every built page that carries the attribute, and this floor.

type Hit = { url: string };

async function search(page: import('@playwright/test').Page, q: string) {
	return page.evaluate(async (query) => {
		const pf = await import(/* @vite-ignore */ `${location.origin}/pagefind/pagefind.js`);
		await pf.init();
		const res = await pf.search(query);
		const hits: Hit[] = await Promise.all(res.results.slice(0, 3).map((r: { data: () => Promise<Hit> }) => r.data()));
		return hits.map((h) => new URL(h.url, location.origin).pathname);
	}, q);
}

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko site search holds every documentation page, and finds a layout by its name', async ({ page, request }) => {
	const entry = await (await request.get('/pagefind/pagefind-entry.json')).json();
	expect(entry.languages.en.page_count, 'the search index lost pages: a shell dropped data-pagefind-body').toBeGreaterThanOrEqual(SEARCH_INDEX_FLOOR);

	await page.goto('/overview/', { waitUntil: 'domcontentloaded' });
	for (const [query, first] of [
		['waterfall', '/components/chart/waterfall/'],
		['verdict-grid', '/components/comparison/verdict-grid/'],
		['KaTeX', '/plugins/math/learn/'],
	] as const) {
		const hits = await search(page, query);
		expect(hits[0], `"${query}" should return ${first} first; got ${hits.join(', ')}`).toBe(first);
	}
});
