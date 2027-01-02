// stage-studio-origin.mjs: the built site staged for the Studio's own origin, https://feybon.studio (#4223).
// The pure halves on in-memory input, then one stage() over a tiny built tree in a temp folder.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { asTestPage, frozenUnhashed, HASHED_ASTRO_NAME, hostCacheControl, immutablePatterns, isPage, KEEP_PAGES, MANIFEST_LINK, patternRegExp, redirectLines, SITE_ORIGIN, stage, studioHeaders, studioManifest, withManifestLink, withTestOrigins } from './stage-studio-origin.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'public');

describe('stage-studio-origin', () => {
	it('a page is an index.html outside the engine tree; the engine tree\'s frames are files the Studio loads', () => {
		expect(isPage('index.html')).toBe(true);
		expect(isPage('overview/index.html')).toBe(true);
		expect(isPage('playground/index.html')).toBe(true);
		// The failing arm of the first draft: these are frames, never pages, and a 301 would break every preview.
		expect(isPage('playground/v/abc123/feybon-sandbox.html')).toBe(false);
		expect(isPage('playground/v/abc123/newcomer/dark/index.html')).toBe(false);
		expect(isPage('404.html')).toBe(false);
	});

	it('every page 301s to the same path on feybon.com; /studio/ comes home to /; kept pages and assets never redirect', () => {
		const lines = redirectLines([
			'index.html',
			'overview/index.html',
			'studio/index.html',
			'studio/component-catalog.json',
			'offline/index.html',
			'404.html',
			'sw.js',
			'_astro/x.js',
			'playground/index.html',
			'playground/v/abc123/feybon-sandbox.html',
		]);
		expect(lines).toEqual([
			'/studio/ / 301',
			'/studio / 301',
			`/overview/ ${SITE_ORIGIN}/overview/ 301`,
			`/overview ${SITE_ORIGIN}/overview/ 301`,
			`/playground/ ${SITE_ORIGIN}/playground/ 301`,
			`/playground ${SITE_ORIGIN}/playground/ 301`,
		]);
		expect(SITE_ORIGIN).toBe('https://feybon.com');
		expect([...KEEP_PAGES].sort()).toEqual(['404.html', 'gift/index.html', 'offline/index.html']);
	});

	it('the real _headers loses only its noindex rule; every cache and CORS rule stays', () => {
		const source = fs.readFileSync(path.join(PUBLIC, '_headers'), 'utf8');
		expect(source).toMatch(/^\/\*\n\s+X-Robots-Tag: noindex$/m);
		const out = studioHeaders(source);
		expect(out).not.toMatch(/X-Robots-Tag/i);
		const rules = (t) => t.split('\n').filter((l) => l && !l.startsWith('#'));
		const kept = rules(source).filter((l) => !/^\/\*$/.test(l) && !/X-Robots-Tag/i.test(l));
		expect(rules(out)).toEqual(kept);
		expect(kept.length).toBeGreaterThan(5);
	});

	it('hashed build files are cached for good, the service worker revalidates, and no path gets two Cache-Control rules', () => {
		const out = studioHeaders(fs.readFileSync(path.join(PUBLIC, '_headers'), 'utf8'));
		// [pattern, Cache-Control] for every rule that sets one.
		const cc = [];
		let pattern = null;
		for (const l of out.split('\n')) {
			if (!l || l.startsWith('#')) continue;
			if (!/^\s/.test(l)) pattern = l;
			else if (/^\s+Cache-Control:/i.test(l)) cc.push([pattern, l.replace(/^\s+Cache-Control:\s*/i, '')]);
		}
		const rule = (p) => cc.filter(([q]) => q === p).map(([, v]) => v);
		expect(rule('/_astro/*')).toEqual(['public, max-age=31536000, immutable']);
		expect(rule('/sw.js')).toEqual(['no-cache']);
		// Cloudflare Pages joins two matching values with a comma, so `immutable` could end up beside `no-cache`.
		// A placeholder matches one path segment, a splat anything.
		const re = patternRegExp;
		const example = (p) => p.replace(/:\w+/g, 'abc123').replace(/\*/g, 'f/x.js');
		// The folders baked after the hash (bake-newcomer-frame.mjs, bake-studio-newcomer.mjs, the home bake) can change
		// under one URL, so no rule may freeze them; the HTML pages and the web manifest stay on Cloudflare's max-age=0.
		for (const p of ['/playground/v/abc123/newcomer/light/index.html', '/playground/v/abc123/studio-newcomer/a.json', '/playground/v/abc123/home-bake/a.html', '/', '/index.html', '/site.webmanifest']) {
			expect(cc.filter(([q]) => re(q).test(p)).map(([q]) => q), p).toEqual([]);
		}
		expect(cc.filter(([q]) => re(q).test('/playground/v/abc123/feybon-runtime.js')).map(([, v]) => v)).toEqual(['public, max-age=31536000, immutable']);
		for (const [p] of cc) {
			const hits = cc.filter(([q]) => re(q).test(example(p))).map(([q]) => q);
			expect(hits, `${example(p)} matches ${hits.join(' and ')}`).toEqual([p]);
		}
	});

	it('a local server caches like the host: hashed files for good, everything else checked every time', () => {
		const cc = hostCacheControl(fs.readFileSync(path.join(PUBLIC, '_headers'), 'utf8'));
		for (const p of ['/_astro/a.12345678.js', '/playground/v/abc123/feybon-runtime.js', '/playground/v/abc123/palettes/cuoio.css']) expect(cc(p), p).toBe('public, max-age=31536000, immutable');
		for (const p of ['/', '/studio/', '/gift', '/404.html', '/site.webmanifest', '/favicon.ico', '/studio/component-catalog.json', '/playground/v/abc123/home-bake/a.html']) expect(cc(p), p).toBe('public, max-age=0, must-revalidate');
		expect(cc('/sw.js')).toBe('no-cache');
	});

	it('the manifest opens the app at / and keeps only shortcuts inside its own scope', () => {
		const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'site.webmanifest'), 'utf8'));
		const out = studioManifest(manifest);
		expect(out.start_url).toBe('/');
		expect(out.scope).toBe('/');
		for (const s of out.shortcuts) expect(s.url.startsWith('/') && !s.url.startsWith('/studio/'), s.url).toBe(true);
		expect(out.shortcuts.map((s) => s.url)).toEqual(['/?new=1']);
		expect(manifest.start_url).toBe('/studio/'); // the input is left alone
	});

	it('the manifest link goes beside the apple-touch-icon link, once; the Studio page must have that anchor', () => {
		const head = '<head><link rel="apple-touch-icon" href="/i.png" /></head>';
		expect(withManifestLink(head)).toBe(`<head>${MANIFEST_LINK}<link rel="apple-touch-icon" href="/i.png" /></head>`);
		expect(withManifestLink(withManifestLink(head))).toBe(withManifestLink(head));
		expect(withManifestLink('<p>offline</p>')).toBe('<p>offline</p>');
		expect(() => withManifestLink('<p>no head tags</p>', { required: true })).toThrow(/apple-touch-icon/);
	});

	it('frozenUnhashed() lists every file a year-long rule would freeze that its URL hash does not cover; stage() refuses them', () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-frozen-'));
		const put = (root, f, text) => {
			fs.mkdirSync(path.dirname(path.join(tmp, root, f)), { recursive: true });
			fs.writeFileSync(path.join(tmp, root, f), text);
		};
		const headers = '/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n/playground/v/:hash/:file\n  Cache-Control: public, max-age=31536000, immutable\n/playground/v/:hash/hljs/*\n  Cache-Control: public, max-age=31536000, immutable\n/sw.js\n  Cache-Control: no-cache\n';
		for (const [f, text] of [['playground/v/h/feybon-runtime.js', 'rt'], ['playground/v/h/hljs/a.js', 'a'], ['playground/v/h/feybon-dagre.js', 'old']]) put('public', f, text);
		const files = {
			'_astro/StudioIsland.BuwueWTU.js': 'x', // hashed: fine
			'_astro/deck-search.worker-H8LUyC4Y.js': 'x', // hashed with a dash: fine
			'_astro/ec.0vx5m.css': 'x', // Expressive Code's hash: fine
			'_astro/plain.js': 'x', // no hash
			'playground/v/h/feybon-runtime.js': 'rt', // the hash's input, unchanged: fine
			'playground/v/h/hljs/a.js': 'a', // fine
			'playground/v/h/feybon-dagre.js': 'new', // rewritten after the hash
			'playground/v/h/hljs/late.js': 'l', // written after the hash
			'playground/v/h/newcomer/light/index.html': 'n', // baked, but no rule freezes it: fine
			'sw.js': 's', // not frozen: fine
		};
		for (const [f, text] of Object.entries(files)) put('dist', f, text);
		const bad = frozenUnhashed(path.join(tmp, 'dist'), path.join(tmp, 'public'), Object.keys(files), headers);
		expect(bad).toEqual([
			'_astro/plain.js: no content hash in the name',
			'playground/v/h/feybon-dagre.js: bytes differ from the hash\'s input',
			'playground/v/h/hljs/late.js: not among the hash\'s inputs (written after the hash)',
		]);
		put('dist', '_headers', headers);
		put('dist', 'studio/index.html', '<link rel="apple-touch-icon" href="/i.png" />');
		put('dist', 'site.webmanifest', '{}');
		expect(() => stage(path.join(tmp, 'dist'), path.join(tmp, 'out'), path.join(tmp, 'public'))).toThrow(/3 file\(s\) for a year/);
	});

	it('takes an /_astro/ name as hashed only when it is shaped like one (a shape check: `deck-searcher.js` would pass), and treats a long max-age as frozen', () => {
		for (const n of ['_astro/StudioIsland.BuwueWTU.js', '_astro/deck-search.worker-H8LUyC4Y.js', '_astro/harfbuzz-subset-CqM5puX-.js', '_astro/ec.0vx5m.css', '_astro/x.abcdefgh.js']) expect(HASHED_ASTRO_NAME.test(n), n).toBe(true);
		for (const n of ['_astro/plain.js', '_astro/some-module.js', '_astro/deck-search.worker.js', '_astro/page-layout.css', '_astro/x.abcdefg.js', '_astro/x.abcdefghi.js']) expect(HASHED_ASTRO_NAME.test(n), n).toBe(false);
		const frozen = immutablePatterns('/a/*\n  Cache-Control: public, max-age=31536000\n/b/*\n  Cache-Control: max-age=86400\n/c/*\n  Cache-Control: max-age=14400, must-revalidate\n/d/*\n  Cache-Control: no-cache\n');
		expect(frozen.map(String)).toEqual([String(patternRegExp('/a/*')), String(patternRegExp('/b/*'))]);
	});

	it('stage() writes the Studio page to /index.html with only the manifest link added and drops every other page', () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-studio-'));
		const dist = path.join(tmp, 'dist');
		const put = (f, text) => {
			fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
			fs.writeFileSync(path.join(dist, f), text);
		};
		put('index.html', 'landing');
		const ICON = '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />';
		put('studio/index.html', `<meta http-equiv="Content-Security-Policy" content="x">${ICON}studio`);
		put('studio/component-catalog.json', '{}');
		put('overview/index.html', 'overview');
		put('offline/index.html', 'offline');
		put('playground/v/h/feybon-sandbox.html', 'frame');
		put('gift/index.html', `${ICON}gift`);
		put('CNAME', 'feybon.com');
		put('sitemap-index.xml', '<sitemapindex/>');
		put('sitemap-0.xml', '<urlset/>');
		put('robots.txt', 'User-agent: *\nSitemap: https://feybon.com/sitemap-index.xml\n');
		put('_headers', '# Keep every preview out of search results (#3207). Only Cloudflare\n# reads this file.\n/*\n  X-Robots-Tag: noindex\n/x/*\n  Cache-Control: no-store\n');
		put('site.webmanifest', JSON.stringify({ start_url: '/studio/', scope: '/', shortcuts: [{ url: '/overview/' }] }));
		const out = path.join(tmp, 'out');
		stage(dist, out);
		const has = (f) => fs.existsSync(path.join(out, f));
		expect(fs.readFileSync(path.join(out, 'index.html'), 'utf8')).toBe(`<meta http-equiv="Content-Security-Policy" content="x">${MANIFEST_LINK}${ICON}studio`);
		expect(fs.readFileSync(path.join(out, 'gift/index.html'), 'utf8')).toBe(`${MANIFEST_LINK}${ICON}gift`);
		expect(fs.readFileSync(path.join(out, 'offline/index.html'), 'utf8')).toBe('offline');
		expect(has('studio/index.html')).toBe(false);
		expect(has('overview/index.html')).toBe(false);
		expect(has('offline/index.html')).toBe(true);
		expect(has('studio/component-catalog.json')).toBe(true);
		expect(has('playground/v/h/feybon-sandbox.html')).toBe(true);
		expect(fs.readFileSync(path.join(out, '_redirects'), 'utf8')).toBe(`/studio/ / 301\n/studio / 301\n/overview/ ${SITE_ORIGIN}/overview/ 301\n/overview ${SITE_ORIGIN}/overview/ 301\n`);
		expect(has('gift/index.html')).toBe(true);
		// The list the service worker evicts by is of this copy: its own pages, none of the site's.
		const listed = JSON.parse(fs.readFileSync(path.join(out, '_site-files.json'), 'utf8'));
		expect(listed).toEqual(expect.arrayContaining(['index.html', 'gift/index.html', 'robots.txt']));
		expect(listed).not.toContain('overview/index.html');
		for (const f of ['CNAME', 'sitemap-index.xml', 'sitemap-0.xml']) expect(has(f), f).toBe(false);
		expect(fs.readFileSync(path.join(out, 'robots.txt'), 'utf8')).toBe('User-agent: *\nAllow: /\n');
		const headers = fs.readFileSync(path.join(out, '_headers'), 'utf8');
		expect(headers).not.toMatch(/X-Robots-Tag|Keep every preview|reads this file\./i);
		expect(headers).toMatch(/\/x\/\*\n {2}Cache-Control: no-store/);
		expect(has('index.html') && fs.readFileSync(path.join(dist, 'index.html'), 'utf8')).toBe('landing'); // dist is untouched
		fs.rmSync(tmp, { recursive: true, force: true });
	});

	describe('--test, for the test address', () => {
		const PAGE = '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\' https://feybon.com https://feybon.studio; img-src https://feybon.studio"><title>Feybon Studio</title><meta name="feybon-build" content="1.0.0-rc.3 89946a4 2027-01-02"><link rel="canonical" href="https://feybon.studio/"></head><body><a href="/" aria-label="Feybon — home">F</a></body></html>';

		it('marks the page: title, version, label, no search engines; links still point at feybon.studio', () => {
			const out = asTestPage(PAGE);
			expect(out).toContain('<title>Feybon Test</title>');
			expect(out).toContain('content="1.0.0-rc.3+test 89946a4 2027-01-02"');
			expect(out).toContain('<meta name="robots" content="noindex">');
			expect(out).toContain('content:"Test"');
			expect(out).toContain('<link rel="canonical" href="https://feybon.studio/">');
		});

		it('refuses a page it cannot mark: an unmarked test page looks like the real Studio', () => {
			expect(() => asTestPage(PAGE.replace('Feybon — home', 'Feybon'))).toThrow(/logo link/);
			expect(() => asTestPage(PAGE.replace('feybon-build', 'build'))).toThrow(/build tag/);
			expect(() => asTestPage(PAGE.replace('<title>Feybon Studio</title>', ''))).toThrow(/<title>/);
		});

		it('names the test addresses in the content policy, in every directive that names feybon.studio, and nowhere else', () => {
			const both = 'https://feybon.studio https://test.feybon.studio https://test.feybon-studio.pages.dev';
			const out = withTestOrigins(PAGE);
			expect(out).toContain(`content="default-src 'self' https://feybon.com ${both}; img-src ${both}"`);
			expect(out).toContain('href="https://feybon.studio/"');
		});

		it('the app draws the logo link the label hangs on, in both the first paint and the app', () => {
			for (const f of ['StudioChromeSkeleton.tsx', 'StudioShell.tsx']) {
				expect(fs.readFileSync(path.join(import.meta.dirname, '../src/components/studio', f), 'utf8'), f).toContain('<a href={HOME_HREF} aria-label="Feybon — home"');
			}
		});

		it('stage() leaves a release unmarked, and keeps the test copy out of search engines', () => {
			const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-studio-test-'));
			const dist = path.join(tmp, 'dist');
			const put = (f, text) => {
				fs.mkdirSync(path.dirname(path.join(dist, f)), { recursive: true });
				fs.writeFileSync(path.join(dist, f), text);
			};
			put('studio/index.html', PAGE.replace('<title>', '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" /><title>'));
			put('offline/index.html', PAGE);
			put('_headers', '/*\n  X-Robots-Tag: noindex\n/x/*\n  Cache-Control: no-store\n');
			put('site.webmanifest', JSON.stringify({ name: 'Feybon Studio', short_name: 'Feybon', start_url: '/studio/', scope: '/', shortcuts: [] }));
			const read = (test, f) => fs.readFileSync(path.join(tmp, String(test), f), 'utf8');
			for (const test of [true, false]) stage(dist, path.join(tmp, String(test)), undefined, { test });
			expect(read(true, '_headers')).toContain('X-Robots-Tag: noindex');
			expect(read(false, '_headers')).not.toMatch(/X-Robots-Tag/);
			expect(JSON.parse(read(true, 'site.webmanifest')).name).toBe('Feybon Test');
			expect(JSON.parse(read(false, 'site.webmanifest')).name).toBe('Feybon Studio');
			expect(read(true, 'index.html')).toContain('+test');
			expect(read(false, 'index.html')).not.toMatch(/\+test|noindex|content:"Test"|test\.feybon/);
			expect(read(true, 'offline/index.html')).toContain('https://test.feybon.studio');
			expect(read(false, 'offline/index.html')).toBe(PAGE);
			fs.rmSync(tmp, { recursive: true, force: true });
		});
	});
});
