import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	absoluteLinks,
	canonicalUrl,
	DESCRIBEDBY_TAG,
	isIndexable,
	LLMS_FULL_PARTS,
	llmsFullTxt,
	llmsTxt,
	MOVED_ROUTES,
	movedRouteProblems,
	PUBLISHED_ROUTES_FILE,
	parsePublishedRoutes,
	RETIRED_ROUTES,
	recordPublishedRoutes,
	robotsTxt,
	sourceRoute,
	twinPath,
	withDescribedBy,
} from './discovery.mjs';

const SITE = new URL('https://feybon.com');

describe('isIndexable', () => {
	it('keeps docs, catalog hubs and Learn pages', () => {
		for (const p of ['/', '/guides/cli/', '/libraries/', '/libraries/filo/learn/', '/plugins/math/'])
			expect(isIndexable(p), p).toBe(true);
	});
	it('drops library demo shells, prototypes, fixtures, the gift card and the offline page', () => {
		for (const p of ['/libraries/filo/', '/proto/anima/', '/vetrina-tour/', '/gift/', '/offline/'])
			expect(isIndexable(p), p).toBe(false);
	});
	it('drops the retired Studio addresses: the Studio lives on feybon.studio, never on feybon.com', () => {
		expect([...RETIRED_ROUTES]).toEqual(['/studio/', '/drawing-board/', '/workbench/']);
		for (const p of RETIRED_ROUTES) expect(isIndexable(p), p).toBe(false);
	});
});

describe('canonicalUrl', () => {
	it('joins the site and the path, and is absent without a site', () => {
		expect(canonicalUrl(SITE, '/guides/cli/')).toBe('https://feybon.com/guides/cli/');
		expect(canonicalUrl(undefined, '/guides/cli/')).toBeUndefined();
	});
});

describe('robotsTxt', () => {
	it('allows everything and names the sitemap in production', () => {
		const txt = robotsTxt({ site: SITE, index: true });
		expect(txt).toContain('User-agent: *\nAllow: /');
		expect(txt).toContain('Sitemap: https://feybon.com/sitemap-index.xml');
		// Search engines are kept off the Markdown copies; every other crawler is not.
		expect(txt).toMatch(/User-agent: Googlebot\nUser-agent: Bingbot\nAllow: \/\nDisallow: \/\*\.md\$/);
		expect(txt).toContain('Allow: /playground/v/');
		expect(txt.split('User-agent: Googlebot')[0]).not.toContain('Disallow');
	});
	it('keeps search engines off every Playground build folder, never off the files inside them', () => {
		// Google's documented precedence: the longest matching rule wins, and Allow wins a tie.
		// `*` matches any run of characters and a trailing `$` anchors the end.
		const group = robotsTxt({ site: SITE, index: true }).split('User-agent: Bingbot\n')[1].split('\n\n')[0];
		const rules = group
			.split('\n')
			.flatMap((l) => {
				const m = l.match(/^(Allow|Disallow): (.+)$/);
				if (!m) return [];
				const [, kind, pattern] = m;
				return [{ kind, pattern, re: new RegExp(`^${pattern.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}`) }];
			});
		const allowed = (path: string) => {
			const hits = rules.filter((r) => r.re.test(path)).sort((a, b) => b.pattern.length - a.pattern.length || (a.kind === 'Allow' ? -1 : 1));
			return !hits.length || hits[0].kind === 'Allow';
		};
		for (const path of [
			'/playground/v/0e339376edfc/palettes/',
			'/playground/v/f2ea58ec9f09/newcomer/',
			'/playground/v/f2ea58ec9f09/studio-newcomer/',
			'/playground/v/f2ea58ec9f09/home-bake/',
			'/playground/v/f2ea58ec9f09/a-folder-added-later/',
			'/guides/cli.md',
		])
			expect(allowed(path), path).toBe(false);
		for (const path of [
			'/',
			'/playground/',
			'/playground/?c=table&view=read',
			'/playground/v/0e339376edfc/palettes/cuoio.css',
			'/playground/v/0e339376edfc/palettes/fonts/inter.woff2',
			'/playground/v/f2ea58ec9f09/newcomer/light/index.html',
			'/playground/v/f2ea58ec9f09/newcomer/light/',
			'/playground/v/f2ea58ec9f09/newcomer/dark/',
			'/playground/v/f2ea58ec9f09/samples/quarterly.md',
			'/playground/v/f2ea58ec9f09/home-bake/bake.json',
			'/playground/v/f2ea58ec9f09/home-bake/palettes/cuoio.css',
			'/playground/v/f2ea58ec9f09/feybon-playground.js',
			'/guides/themes/',
		])
			expect(allowed(path), path).toBe(true);
	});
	it('disallows everything on a preview deploy', () => {
		const txt = robotsTxt({ site: SITE, index: false });
		expect(txt).toContain('Disallow: /');
		expect(txt).not.toContain('Sitemap:');
	});
});

describe('llmsTxt', () => {
	it('is a short router with absolute links', () => {
		const txt = llmsTxt({ site: SITE });
		expect(txt.startsWith('# Feybon\n\n> ')).toBe(true);
		// Article pages link their Markdown copy; a page with no copy links the page.
		expect(txt).toContain('(https://feybon.com/getting-started.md)');
		expect(txt).toContain('(https://feybon.com/layouts.md)');
		expect(txt).toContain('(https://feybon.com/features/)');
		expect(new TextEncoder().encode(txt).length).toBeLessThan(4096);
	});
	it('routes an agent to start.md, then layouts.md, and names the engine version it describes', () => {
		const txt = llmsTxt({ site: SITE, version: '9.8.7' });
		expect(txt).toContain('The agent pack below describes engine 9.8.7.');
		expect(txt).toContain('(https://feybon.com/agents/start.md)');
		expect(txt).toContain('(https://feybon.com/agents/layouts.md)');
		expect(txt).toContain('`<!-- @meta{NAME} -->`');
		expect(llmsTxt({ site: SITE })).not.toContain('describes engine');
	});
});

describe('absoluteLinks', () => {
	const base = 'https://feybon.com/agents/start.md';
	it('makes a relative link absolute against its own file', () => {
		expect(absoluteLinks('See [layouts](./layouts.md) and [m](authoring/m.md#x "t").', base)).toBe(
			'See [layouts](https://feybon.com/agents/layouts.md) and [m](https://feybon.com/agents/authoring/m.md#x "t").',
		);
	});
	it('leaves absolute, root-relative-elsewhere schemes, anchors and code alone', () => {
		const text = ['[a](https://x.example/y) [b](#here) [c](mailto:a@b.c)', '`![p](photo.jpg)`', '```md', '![p](photo.jpg)', '```'].join('\n');
		expect(absoluteLinks(text, base)).toBe(text);
	});
	it('resolves a root-relative link against the site', () => {
		expect(absoluteLinks('[cli](/guides/cli.md)', base)).toBe('[cli](https://feybon.com/guides/cli.md)');
	});
});

describe('llmsFullTxt', () => {
	const parts = [
		{ path: '/agents/start.md', text: '# Write a deck\n\n<!-- @meta{layout=title} -->\n\n' },
		{ path: '/spec/ffm.md', text: '# FFM\n' },
	];
	it('joins the parts whole and in order, each under its source URL', () => {
		const txt = llmsFullTxt({ site: SITE, version: '9.8.7', parts });
		expect(txt.startsWith('# Feybon: the authoring contract in one file\n')).toBe(true);
		expect(txt).toContain('for engine 9.8.7');
		const a = txt.indexOf('Source: https://feybon.com/agents/start.md\n\n# Write a deck\n\n<!-- @meta{layout=title} -->\n');
		const b = txt.indexOf('Source: https://feybon.com/spec/ffm.md\n\n# FFM\n');
		expect(a).toBeGreaterThan(0);
		expect(b).toBeGreaterThan(a);
		expect(txt.endsWith('# FFM\n')).toBe(true);
	});
	it('is scoped to the authoring contract the owner chose, and the router links it', () => {
		expect(LLMS_FULL_PARTS).toEqual(['/agents/start.md', '/agents/layouts.md', '/guides/authoring.md', '/reference/front-matter.md', '/spec/ffm.md']);
		expect(llmsTxt({ site: SITE })).toContain('(https://feybon.com/llms-full.txt)');
	});
});

describe('twinPath', () => {
	it('puts a page\'s Markdown copy at its path plus .md, and keeps the portal file for /layouts/', () => {
		expect(twinPath('/guides/cli/')).toBe('/guides/cli.md');
		expect(twinPath('/')).toBe('/index.md');
		expect(twinPath('/layouts/')).toBe('/layouts.md');
	});
});

describe('withDescribedBy', () => {
	it('adds the llms.txt describedby tag at the end of <head>, once', () => {
		const once = withDescribedBy('<html><head><title>x</title></head><body></body></html>');
		expect(once).toBe(`<html><head><title>x</title>${DESCRIBEDBY_TAG}</head><body></body></html>`);
		expect(withDescribedBy(once)).toBe(once);
	});
	it('leaves a document with no </head> alone', () => {
		expect(withDescribedBy('<p>fragment</p>')).toBe('<p>fragment</p>');
	});
	it('writes the tag homeAgentEntryProblems looks for', () => {
		expect(DESCRIBEDBY_TAG).toBe('<link rel="describedby" type="text/plain" href="/llms.txt">');
	});
});

describe('movedRouteProblems', () => {
	const moved = { '/old': '/new/' };
	const pages = new Set(['/', '/new/']);
	const indexable = new Set(['/', '/new/']);
	const sources = new Set(['/', '/new/']);
	const ledger = ['/', '/new/', '/old/'];

	it('passes when every published route is built or forwarded', () => {
		expect(movedRouteProblems({ ledger, pages, indexable, sources, moved })).toEqual([]);
	});
	it('fails when a published page is gone and nothing forwards it', () => {
		const out = movedRouteProblems({ ledger: [...ledger, '/gone/'], pages, indexable, sources, moved });
		expect(out).toHaveLength(1);
		expect(out[0]).toMatch(/^\/gone\/ was published and is gone; add it to MOVED_ROUTES/);
	});
	it('passes when a published page is gone on purpose: a retired route answers 404, with no redirect', () => {
		expect(movedRouteProblems({ ledger: [...ledger, '/gone/'], pages, indexable, sources, moved, retired: ['/gone/'] })).toEqual([]);
	});
	it('fails when a redirect points at a page that was not built', () => {
		expect(movedRouteProblems({ ledger, pages, indexable, sources, moved: { '/old': '/missing/' } })).toEqual([
			'/old redirects to /missing/, which was not built; point it at the page that covers it now',
		]);
	});
	it('fails when a source still builds a page at a redirect source, which the built output never shows', () => {
		// The build wrote only the stub at /old/, so `pages` cannot show the clash; `sources` can.
		const out = movedRouteProblems({ ledger, pages, indexable, sources: new Set([...sources, '/old/']), moved });
		expect(out).toEqual([
			'/old is in MOVED_ROUTES, but a source still builds a page there, which the redirect replaces without a word; drop the redirect or the page',
		]);
	});
	it('fails when a built page has no known source, so a new page generator cannot hide from the check', () => {
		const out = movedRouteProblems({ ledger: [...ledger, '/made/'], pages: new Set([...pages, '/made/']), indexable, sources, moved });
		expect(out).toEqual([
			"/made/ was built, but no page source explains it; teach check-discovery.mjs's pageSources, or a redirect could hide that page",
		]);
	});
	it('fails when a new indexable page or a redirect source is missing from the ledger', () => {
		const out = movedRouteProblems({ ledger: ['/', '/new/'], pages: new Set([...pages, '/fresh/']), indexable: new Set([...indexable, '/fresh/']), sources: new Set([...sources, '/fresh/']), moved });
		expect(out).toEqual([
			`/fresh/ is a new indexable page missing from ${PUBLISHED_ROUTES_FILE}; run \`npm run routes:record\``,
			`/old/ is in MOVED_ROUTES but not in ${PUBLISHED_ROUTES_FILE}; run \`npm run routes:record\``,
		]);
	});
	it('reads the ledger without comments or blank lines', () => {
		expect(parsePublishedRoutes('# header\n/\n\n/a/ # note\n')).toEqual(['/', '/a/']);
	});
	it('records a missing route in sorted place under the header, and nothing when none is missing', () => {
		const text = '# one\n# two\n/\n/b/\n/d/\n';
		expect(recordPublishedRoutes(text, ['/c/', '/a/', '/c/', '/b/'])).toBe('# one\n# two\n/\n/a/\n/b/\n/c/\n/d/\n');
		expect(recordPublishedRoutes(text, ['/', '/d/'])).toBeNull();
	});
	it('keeps the committed ledger sorted, so two branches adding pages touch different lines', () => {
		const routes = parsePublishedRoutes(fs.readFileSync(path.join(__dirname, 'published-routes.txt'), 'utf8'));
		expect(routes).toEqual([...new Set(routes)].sort());
	});
	it('keeps every redirect source in the committed ledger, so dropping a redirect fails the build', () => {
		const ledgerRoutes = new Set(parsePublishedRoutes(fs.readFileSync(path.join(__dirname, 'published-routes.txt'), 'utf8')));
		for (const from of Object.keys(MOVED_ROUTES)) expect(ledgerRoutes.has(`${from}/`), from).toBe(true);
	});
});

describe('sourceRoute', () => {
	it('maps page files, docs content and a static index.html to the route they build', () => {
		expect(sourceRoute('index.astro')).toBe('/');
		expect(sourceRoute('comparison.astro')).toBe('/comparison/');
		expect(sourceRoute('libraries/suono/index.astro')).toBe('/libraries/suono/');
		expect(sourceRoute('guides/status.mdx')).toBe('/guides/status/');
		expect(sourceRoute('guides/inline/index.md')).toBe('/guides/inline/');
		expect(sourceRoute('offline/index.html')).toBe('/offline/');
	});
	it('maps nothing for a dynamic route, a private file, an endpoint, a stray file or the 404 page', () => {
		for (const rel of ['components/[bucket]/[name].astro', '_ui-proof.astro', 'lib/_part.astro', 'robots.txt.ts', 'offline/page.html', 'README', '404.md', '404.astro'])
			expect(sourceRoute(rel), rel).toBeNull();
	});
});
