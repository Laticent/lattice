import { describe, expect, it } from 'vitest';
import { catalogLinkProblems, duplicateSnippetProblems, selfCanonicalProblems, siteSchemaProblems } from './search-signals.mjs';

const O = 'https://feybon.com';
const page = (title, desc, canonical) =>
	`<html><head><title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${canonical}"></head><body></body></html>`;

describe('selfCanonicalProblems', () => {
	it('passes a page whose canonical is itself', () => {
		expect(selfCanonicalProblems(page('a', 'b', `${O}/layouts/anchor/title/`), '/layouts/anchor/title/', O)).toEqual([]);
	});
	it('fails a layout page whose canonical points at /layouts/', () => {
		expect(selfCanonicalProblems(page('a', 'b', `${O}/layouts/`), '/layouts/anchor/title/', O)).toHaveLength(1);
	});
	it('passes a moved page whose canonical names its new home, and fails it naming itself or any other URL', () => {
		const moved = { '/studio/': 'https://feybon.studio/' };
		expect(selfCanonicalProblems(page('a', 'b', 'https://feybon.studio/'), '/studio/', O, moved)).toEqual([]);
		expect(selfCanonicalProblems(page('a', 'b', `${O}/studio/`), '/studio/', O, moved)).toHaveLength(1);
		expect(selfCanonicalProblems(page('a', 'b', 'https://feybon.studio/'), '/guides/', O, moved)).toHaveLength(1);
	});
	it('fails a page with no canonical, and ignores one inside a comment', () => {
		expect(selfCanonicalProblems(`<head><!-- <link rel="canonical" href="${O}/x/"> --></head>`, '/x/', O)).toEqual(['/x/ has no canonical link']);
	});
});

describe('duplicateSnippetProblems', () => {
	it('passes pages with their own title and description', () => {
		expect(duplicateSnippetProblems([['/a/', page('A', 'one', '')], ['/b/', page('B', 'two', '')]])).toEqual([]);
	});
	it('fails two pages that share a description, naming both', () => {
		const [p] = duplicateSnippetProblems([['/plugins/math/', page('A', 'same', '')], ['/plugins/math/learn/', page('B', 'same', '')]]);
		expect(p).toMatch(/\/plugins\/math\/, \/plugins\/math\/learn\/ share one description/);
	});
	it('fails two pages that share a title', () => {
		expect(duplicateSnippetProblems([['/a/', page('T', 'one', '')], ['/b/', page('T', 'two', '')]])).toHaveLength(1);
	});
});

describe('siteSchemaProblems', () => {
	const ld = (o) => `<head><script type="application/ld+json">${JSON.stringify(o)}</script></head>`;
	it('passes a homepage with one WebSite record naming the site and its URL', () => {
		expect(siteSchemaProblems(ld({ '@type': 'WebSite', name: 'Feybon', url: `${O}/` }), O)).toEqual([]);
	});
	it('fails a homepage with no record, or only an Article', () => {
		expect(siteSchemaProblems('<head></head>', O)).toHaveLength(1);
		expect(siteSchemaProblems(ld({ '@type': 'Article', headline: 'x' }), O)).toHaveLength(1);
	});
	it('fails a record whose url is another page', () => {
		expect(siteSchemaProblems(ld({ '@type': 'WebSite', name: 'Feybon', url: `${O}/layouts/` }), O)).toHaveLength(1);
	});
});

describe('catalogLinkProblems', () => {
	const routes = ['/layouts/anchor/title/', '/layouts/chart/bar/'];
	it('passes a catalog whose cards are plain links', () => {
		const html = '<body><main><a href="/layouts/anchor/title/">title</a><a href="/layouts/chart/bar/">bar</a></main></body>';
		expect(catalogLinkProblems(html, routes)).toEqual([]);
	});
	it('fails a card that is not a link even when the nav links its page', () => {
		const html = '<body><nav><a href="/layouts/chart/bar/">bar</a></nav><main><a href="/layouts/anchor/title/">t</a><div onclick="go()">bar</div></main></body>';
		expect(catalogLinkProblems(html, routes)).toHaveLength(1);
	});
	it('fails when there are no routes to check', () => {
		expect(catalogLinkProblems('<main></main>', [])).toHaveLength(1);
	});
	it('fails a card that is only a click handler, and a link inside a <template>', () => {
		const html = '<body><main><a href="/layouts/anchor/title/">t</a><div data-href="/layouts/chart/bar/" onclick="open()">bar</div><template><a href="/layouts/chart/bar/">bar</a></template></main></body>';
		expect(catalogLinkProblems(html, routes)).toHaveLength(1);
	});
});
