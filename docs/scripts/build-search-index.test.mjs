// Unit tests for scripts/build-search-index.mjs and the menu's side (src/lib/docs-search-client.ts). No site build:
// pages are small HTML strings.
import { describe, expect, it } from 'vitest';
import { resultLine } from '../src/lib/docs-search.mjs';
import { loadDocsSearch } from '../src/lib/docs-search-client';
import { buildSearchIndex, pageSearchDoc } from './build-search-index.mjs';

const page = (main, { title = 'Front matter reference | Lattice', description = 'Every key a deck can set.' } = {}) =>
	`<!doctype html><html><head><title>${title}</title><meta name="description" content="${description}"></head><body><nav>Site nav words</nav>${main}</body></html>`;

const FRONT = page(`<main data-pagefind-body>
	<h1>Front matter reference</h1>
	<p>Set <code>theme</code> and <code>size</code> once, in the front-matter block at the top.</p>
	<h2 id="theme">Theme <a class="sl-anchor-link" href="#theme"><span class="sr-only">Section titled Theme</span></a></h2>
	<p>Pick a palette.</p><div data-pagefind-ignore>Skip this banner</div>
	<button>Copy</button><script>var hidden = 1</script>
	<h3>Size</h3><p>Sixteen by nine.</p>
</main>`);

describe('pageSearchDoc', () => {
	it('reads the marked element: title, headings, lead and body, less interface', () => {
		const doc = pageSearchDoc(FRONT, '/reference/front-matter/');
		expect(doc).toMatchObject({ id: '/reference/front-matter/', url: '/reference/front-matter/', title: 'Front matter reference', headings: 'Theme · Size', lead: 'Every key a deck can set.' });
		expect(doc.body).toContain('Set theme and size once, in the front-matter block at the top.');
		expect(doc.body).toContain('Pick a palette.');
		expect(doc.body).not.toMatch(/Site nav|Skip this banner|Copy|hidden|Section titled|Front matter reference|Sixteen by nineSize/);
	});

	it('keeps two blocks two words apart', () => {
		const doc = pageSearchDoc(page('<main data-pagefind-body><h1>T</h1><p>alpha</p><p>beta</p></main>'), '/t/');
		expect(doc.body).toBe('alpha beta');
	});

	it('takes the <title> when the page has no <h1>, and skips a page with no marked element', () => {
		expect(pageSearchDoc(page('<main data-pagefind-body><p>words</p></main>'), '/x/').title).toBe('Front matter reference');
		expect(pageSearchDoc(page('<main><h1>App</h1></main>'), '/studio/')).toBeNull();
	});
});

describe('the docs index and the menu', () => {
	const docs = [
		pageSearchDoc(FRONT, '/reference/front-matter/'),
		pageSearchDoc(page('<main data-pagefind-body><h1>Waterfall</h1><h2>Bridge a total</h2><p>Steps from a start to an end.</p></main>', { description: 'A bridge chart.' }), '/components/chart/waterfall/'),
	];
	const saved = buildSearchIndex(docs);
	const fetcher = async () => new Response(JSON.stringify(saved));

	it('says how many pages it holds', () => {
		expect(saved).toMatchObject({ pages: 2, index: { documentCount: 2 } });
	});

	it('finds a page by its title, a joined hyphenated word and a typo, with the matched heading as its line', async () => {
		const search = await loadDocsSearch('/search/docs-index.json', fetcher);
		expect(search.search('waterfall')[0]).toMatchObject({ url: '/components/chart/waterfall/', title: 'Waterfall', line: 'A bridge chart.' });
		expect(search.search('frontmatter')[0]?.url).toBe('/reference/front-matter/');
		expect(search.search('watrefall')[0]?.url).toBe('/components/chart/waterfall/');
		expect(search.search('bridge total')[0]).toMatchObject({ url: '/components/chart/waterfall/', line: 'Bridge a total' });
		expect(search.search('w')).toEqual([]);
		expect(search.search('wa')[0]?.url, 'the word being typed is a prefix from two letters').toBe('/components/chart/waterfall/');
	});

	it('refuses an index from another version, or one that is missing', async () => {
		await expect(loadDocsSearch('/x', async () => new Response(JSON.stringify({ ...saved, version: 99 })))).rejects.toThrow(/another version/);
		await expect(loadDocsSearch('/x', async () => new Response('', { status: 404 }))).rejects.toThrow(/404/);
	});

	it('shows the first heading holding a matched word, else the lead', () => {
		expect(resultLine({ headings: 'Theme · Size', lead: 'L' }, ['size'])).toBe('Size');
		expect(resultLine({ headings: 'Theme · Size', lead: 'L' }, ['palette'])).toBe('L');
	});
});
