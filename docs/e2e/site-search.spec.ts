import { expect, test } from '@playwright/test';
import { SEARCH_INDEX_FLOOR } from '../scripts/check-search-index.mjs';

// SITE SEARCH INDEXES EVERY DOCUMENTATION PAGE, NOT ONLY STARLIGHT'S.
//
// The index holds every page that carries `data-pagefind-body`, and only the Starlight docs did: 61 of 204 pages.
// "waterfall" returned the timing-track specification, not the waterfall layout (docs reader audit,
// engineering/decisions/2026-12-04-docs-reader-audit.md §5.3; #3785 slice 0c). The layout pages (ComponentsLayout),
// the catalog hubs, Learn pages and plugin demos (CatalogLayout), Features and Comparison now mark their <main> too.
// The 18 library demos stay out: each stands alone by design.
//
// The index is MiniSearch's since S4 of the search-engine plan (#4118), built by scripts/build-search-index.mjs and
// searched by ⌘K itself, so this drives the menu a visitor uses rather than the library behind it.
//
// SEARCH_INDEX_FLOOR (186) = 61 docs + 81 layout pages + 42 catalog pages + Features + Comparison, as the audit counted. studio-smoke and the
// docs deploy check the built file (scripts/check-search-index.mjs): every built page that carries the attribute, and this floor.

async function firstDocHit(page: import('@playwright/test').Page, q: string) {
	const field = page.getByPlaceholder('Search docs, jump to a page, switch theme…');
	await field.fill(q);
	const first = page.getByRole('group', { name: 'Documentation' }).getByRole('option').first();
	await expect(first).toBeVisible({ timeout: 15_000 });
	return (await first.getAttribute('data-value'))?.replace(/^doc-/, '');
}

test('@smoke @crosswidth @webkit-phone @webkit-tablet @gecko site search holds every documentation page, and finds a layout by its name', async ({ page, request }) => {
	const saved = await (await request.get('/search/docs-index.json')).json();
	expect(Math.min(saved.pages, saved.index.documentCount), 'the search index lost pages: a shell dropped data-pagefind-body').toBeGreaterThanOrEqual(SEARCH_INDEX_FLOOR);

	await page.goto('/overview/', { waitUntil: 'domcontentloaded' });
	// The signal ⌘K can open: the island that holds the search button has hydrated (Astro removes `ssr` on mount).
	await expect(page.locator('.site-header astro-island:has(button[aria-label^="Search"])').first()).not.toHaveAttribute('ssr');
	await page.locator('.site-header').getByRole('button', { name: /^Search/ }).filter({ visible: true }).first().click();
	for (const [query, first] of [
		['waterfall', '/components/chart/waterfall/'],
		['verdict-grid', '/components/comparison/verdict-grid/'],
		['KaTeX', '/plugins/math/learn/'],
		['frontmatter', '/reference/front-matter/'],
	] as const) {
		await expect.poll(() => firstDocHit(page, query), { message: `"${query}" should return ${first} first`, timeout: 15_000 }).toBe(first);
	}
});
