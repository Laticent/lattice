// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetThemeFetcherCache, createThemeFetcher } from './theme-fetch';
import { composePreviewSheet, FACED_PLUGINS, materializeThemeFontUrls, PREPARED_THEME_FILE, prepareThemeFontUrls, rewriteThemeFontUrls, stripPluginFaces } from './theme-font-urls.mjs';

// Regression guard for the multi-level theme @import closure. The engine's
// resolveThemeImports only inlines an import whose target is already REGISTERED,
// so a chain like a11y-deuteranopia → a11y-base → onyx → lattice renders
// STRIPPED unless the fetcher registers every link. (The bug: only lattice +
// the picked theme were registered, so a11y-base/onyx were missing and the
// @import was dropped — the a11y machinery vanished in the Drawing Board.)

// Minimal theme graph mirroring the real chain — in the MINIFIED form the client
// actually fetches (dist/palettes-min/*-min.css), where the minifier drops the space
// after @import (`@import"a11y-base"`). The closure recursion must match that, or
// it silently registers nothing past the picked theme → stripped render.
const GRAPH: Record<string, string> = {
	'lattice.css': '/* @theme lattice */section{}',
	'a11y-deuteranopia.css': '/* @theme a11y-deuteranopia */@import"a11y-base";:root{--pass:#004982}',
	// Banner comment deliberately contains a literal `@import 'a11y-base'` (prose
	// describing itself) — the real trap that deadlocked the recursion. The scan
	// must strip comments, so the only real dep here is onyx.
	'a11y-base.css': "/* @theme a11y-base — carries @theme only so the engine resolves @import 'a11y-base' */@import\"onyx\";:root{--cat-1-pale:#e8e8e8}",
	'onyx.css': '/* @theme onyx */@import"lattice";:root{--bg:#fff}',
	'indaco.css': "/* @theme indaco */@import'lattice';:root{--accent:#36c}",
};

describe('createThemeFetcher — transitive @import closure', () => {
	let registered: Set<string>;

	beforeEach(() => {
		__resetThemeFetcherCache();
		registered = new Set();
		(globalThis as unknown as { window: unknown }).window = {
			LatticePlayground: {
				// Records the name AS PASSED, and rejects a bare string outright: the
				// contract is that a caller hands the store identity rather than making it
				// regex the sheet, and theme-fetch is the surface where the name was most
				// obviously in hand and thrown away. A regression to the legacy shape here
				// should fail the test, not be quietly tolerated by a mock that re-derives.
				// See engineering/decisions/2026-08-16-theme-identity-ownership.md.
				addThemes: (list: Array<{ name: string; css: string } | string>) => {
					for (const t of list) {
						if (typeof t === 'string') throw new Error('theme-fetch passed bare CSS to addThemes — pass { name, css }');
						registered.add(t.name);
					}
				},
				hasTheme: (name: string) => registered.has(name),
			},
		};
		vi.stubGlobal('fetch', (url: string) => {
			const file = url.split('/').pop() as string;
			const body = GRAPH[file];
			return Promise.resolve({
				ok: body != null,
				status: body != null ? 200 : 404,
				text: () => Promise.resolve(body ?? ''),
			} as Response);
		});
	});

	it('registers the FULL chain for a multi-level theme (a11y-* → a11y-base → onyx → lattice)', async () => {
		const f = createThemeFetcher('/palettes/');
		await f.ensure('a11y-deuteranopia', 'light');
		// Every link must be registered, or the engine drops the @import → stripped render.
		expect([...registered].sort()).toEqual(['a11y-base', 'a11y-deuteranopia', 'lattice', 'onyx']);
	});

	it('still registers a single-level theme (brand → lattice) without over-fetching', async () => {
		const f = createThemeFetcher('/palettes/');
		await f.ensure('indaco', 'light');
		expect(registered.has('indaco')).toBe(true);
		expect(registered.has('lattice')).toBe(true);
		expect(registered.has('onyx')).toBe(false); // not in indaco's chain
	});

	it('tolerates a missing -dark companion (mode-invariant a11y theme) in dark mode', async () => {
		const f = createThemeFetcher('/palettes/');
		await expect(f.ensure('a11y-deuteranopia', 'dark')).resolves.toBeUndefined();
		expect(registered.has('a11y-base')).toBe(true); // light chain still fully registered
	});

	// Red-team regression (Fix A): a palette with NO `-dark` companion (the a11y set; carbone
	// had one added when it grew a light face, so it is no longer an example of this shape)
	// 404s on `ensure(dark)`. The module-shared cache's transient self-heal must NOT drop a 404
	// (a designed negative result) — else it re-fetches the 404 on EVERY render. Fetched ONCE.
	it('negative-caches an absent -dark companion — fetched once, not per render', async () => {
		const calls: Record<string, number> = {};
		vi.stubGlobal('fetch', (url: string) => {
			const file = url.split('/').pop() as string;
			calls[file] = (calls[file] || 0) + 1;
			const body = GRAPH[file];
			return Promise.resolve({ ok: body != null, status: body != null ? 200 : 404, text: () => Promise.resolve(body ?? '') } as Response);
		});
		const f = createThemeFetcher('/palettes/');
		await f.ensure('indaco', 'dark'); // indaco-dark.css is absent → 404
		await f.ensure('indaco', 'dark');
		await f.ensure('indaco', 'dark');
		expect(calls['indaco-dark.css']).toBe(1); // 404 stayed negatively cached across renders
		expect(registered.has('indaco')).toBe(true); // the light palette still registered
	});
});

// Regression guard for #876: lattice.css's @font-face block ships a package-
// relative url(fonts/<file>.woff2) (correct for the npm package, where
// dist/fonts/ sits next to dist/lattice.css) that 404'd wherever the CSS text
// ended up embedded — every consumer inlines it into a <style> with no base
// URL of its own (a srcdoc iframe, the filmstrip), so the relative ref
// resolved against the PARENT PAGE instead of themeBase.
describe('createThemeFetcher — relative font url() rewriting', () => {
	let registeredCss: string[];

	beforeEach(() => {
		__resetThemeFetcherCache();
		registeredCss = [];
		(globalThis as unknown as { window: unknown }).window = {
			LatticePlayground: {
				addThemes: (list: Array<{ name: string; css: string } | string>) => {
					for (const t of list) {
						if (typeof t === 'string') throw new Error('theme-fetch passed bare CSS to addThemes — pass { name, css }');
						registeredCss.push(t.css);
					}
				},
				hasTheme: () => false,
			},
		};
	});

	function stubFetch(css: string) {
		vi.stubGlobal('fetch', () =>
			Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(css) } as Response),
		);
	}

	it('absolutizes an unquoted url(fonts/…) against themeBase', async () => {
		stubFetch("@font-face{src:url(fonts/outfit-300.woff2) format('woff2')}");
		await createThemeFetcher('/playground/v/abc123/palettes/').ensureBase();
		expect(registeredCss[0]).toContain('url(/playground/v/abc123/palettes/fonts/outfit-300.woff2)');
	});

	it("absolutizes a single-quoted url('fonts/…')", async () => {
		stubFetch("@font-face{src:url('fonts/outfit-300.woff2') format('woff2')}");
		await createThemeFetcher('/playground/v/abc123/palettes/').ensureBase();
		expect(registeredCss[0]).toContain("url('/playground/v/abc123/palettes/fonts/outfit-300.woff2')");
	});

	it('absolutizes a double-quoted url("fonts/…")', async () => {
		stubFetch('@font-face{src:url("fonts/outfit-300.woff2") format("woff2")}');
		await createThemeFetcher('/playground/v/abc123/palettes/').ensureBase();
		expect(registeredCss[0]).toContain('url("/playground/v/abc123/palettes/fonts/outfit-300.woff2")');
	});

	// The KaTeX faces are STRIPPED from the base registration until a source actually
	// contains math (2026-08-17 loading audit §9.6) — the engine force-loads every declared
	// face, so leaving them in downloaded ~254KB of math woff2 for a deck with no math.
	// Their url() rewriting still has to be correct for when they ARE registered, so both
	// halves are asserted here.
	it('strips the KaTeX faces from the base registration by default', async () => {
		stubFetch('@font-face{src:url(fonts/KaTeX_Main-Regular.woff2)}');
		await createThemeFetcher('/playground/v/abc123/palettes/').ensureBase();
		expect(registeredCss[0]).toBe('');
	});

	it('routes KaTeX font refs to the sibling katex/fonts/ dir once ensurePluginFaces() asks for them', async () => {
		stubFetch('@font-face{src:url(fonts/KaTeX_Main-Regular.woff2)}');
		const themes = createThemeFetcher('/playground/v/abc123/palettes/');
		await themes.ensureBase();
		await themes.ensurePluginFaces(FACED_PLUGINS);
		const withFaces = registeredCss[registeredCss.length - 1];
		expect(withFaces).toContain('url(/playground/v/abc123/katex/fonts/KaTeX_Main-Regular.woff2)');
		expect(withFaces).not.toContain('palettes/fonts/KaTeX');
	});

	it('keeps the text face while stripping the KaTeX one, and restores both on demand', async () => {
		stubFetch('@font-face{src:url(fonts/outfit-300.woff2)}@font-face{src:url(fonts/KaTeX_Main-Regular.woff2)}');
		const themes = createThemeFetcher('/playground/v/abc123/palettes/');
		await themes.ensureBase();
		expect(registeredCss[0]).toContain('url(/playground/v/abc123/palettes/fonts/outfit-300.woff2)');
		expect(registeredCss[0]).not.toContain('KaTeX_Main-Regular');
		expect(themes.pluginFacesActive()).toBe('');
		await themes.ensurePluginFaces(FACED_PLUGINS);
		const withFaces = registeredCss[registeredCss.length - 1];
		expect(withFaces).toContain('url(/playground/v/abc123/palettes/fonts/outfit-300.woff2)');
		expect(withFaces).toContain('url(/playground/v/abc123/katex/fonts/KaTeX_Main-Regular.woff2)');
		expect(themes.pluginFacesActive()).toBe(FACED_PLUGINS.join(','));
	});

	it('leaves a CSS text with no font url() reference untouched', async () => {
		stubFetch(':root{--accent:#36c}');
		await createThemeFetcher('/playground/v/abc123/palettes/').ensureBase();
		expect(registeredCss[0]).toBe(':root{--accent:#36c}');
	});

	it('does not touch a non-font url() (e.g. a background-image reference)', async () => {
		stubFetch(".hero{background:url('images/hero.svg')}");
		await createThemeFetcher('/playground/v/abc123/palettes/').ensureBase();
		expect(registeredCss[0]).toBe(".hero{background:url('images/hero.svg')}");
	});

	// Documents a real assumption: every current caller's themeBase ends in the
	// literal 'palettes/' (studio.astro/playground.astro/index.astro/Specimen.astro
	// all build it via
	// `joinBase(base, 'palettes/')`), so `.replace(/palettes\/$/, 'katex/fonts/')`
	// always fires. A themeBase WITHOUT that trailing segment does NOT error
	// and does NOT no-op either — `.replace()` returns themeBase UNCHANGED when
	// nothing matches, so katexBase silently degrades to plain themeBase, and
	// the KaTeX rewrite still fires, just against the wrong (non-katex/fonts/)
	// directory. Pinning today's actual behavior here so a future caller with a
	// different themeBase shape gets a visibly-wrong asset 404 to investigate,
	// not a change nobody notices broke KaTeX quietly.
	it('degrades to a WRONG (not katex/fonts/-routed) but still absolute URL when themeBase does not end in "palettes/"', async () => {
		stubFetch('@font-face{src:url(fonts/KaTeX_Main-Regular.woff2)}');
		const themes = createThemeFetcher('/playground/v/abc123/other/');
		await themes.ensureBase();
		// Stripped by default like anywhere else; the degraded routing is what matters here,
		// so ask for the faces before asserting on the URL.
		await themes.ensurePluginFaces(FACED_PLUGINS);
		expect(registeredCss[registeredCss.length - 1]).toBe('@font-face{src:url(/playground/v/abc123/other/KaTeX_Main-Regular.woff2)}');
	});
});

// The engine has ONE `lattice` slot and every consumer on the page renders against whatever is in it.
// With a style loader the slot can hold a SUBSET (only right for the slides the loader scanned), so a
// consumer with no loader must always end up rendering against the whole sheet, and the whole sheet
// must never be replaced by a subset again.
describe('createThemeFetcher — on-demand base (style loader)', () => {
	let registered: Map<string, string>;
	const FULL = '/* full */section{}.funnel{}';
	const fakeLoader = () => {
		let css = '/* floor */';
		let sig = 0;
		return {
			ready: vi.fn(() => Promise.resolve()),
			css: () => css,
			signature: () => String(sig),
			ensureFor: vi.fn((html: string): Promise<'same' | 'grew' | 'whole'> => {
				if (html.includes('everything')) return Promise.resolve('whole');
				if (!html.includes('funnel') || css.includes('.funnel')) return Promise.resolve('same');
				css += '.funnel{}';
				sig++;
				return Promise.resolve('grew');
			}),
			warm: vi.fn(),
			stats: vi.fn(),
		};
	};

	beforeEach(() => {
		__resetThemeFetcherCache();
		registered = new Map();
		(globalThis as unknown as { window: unknown }).window = {
			LatticePlayground: {
				addThemes: (list: Array<{ name: string; css: string }>) => {
					for (const t of list) registered.set(t.name, t.css);
				},
				hasTheme: (name: string) => registered.has(name),
			},
		};
		vi.stubGlobal('fetch', (url: string) => {
			const file = url.split('/').pop() as string;
			const body = file === 'lattice.css' ? FULL : file === 'indaco.css' ? "@import'lattice';:root{--a:1}" : null;
			return Promise.resolve({ ok: body != null, status: body != null ? 200 : 404, text: () => Promise.resolve(body ?? '') } as Response);
		});
	});

	it('registers the loader floor instead of fetching the whole sheet', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		expect(registered.get('lattice')).toBe('/* floor */');
		expect(f.baseSignature()).toBe('s0');
	});

	it('reports no base signature when the fetcher has no loader, so its host signs exactly as before', async () => {
		const f = createThemeFetcher('/palettes/');
		await f.ensure('indaco', 'light');
		expect(f.baseSignature()).toBe('');
	});

	it('growBase re-registers the base with the modules the slides need and reports the change once', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		expect(await f.growBase('<section class="funnel"></section>')).toBe(true);
		expect(registered.get('lattice')).toContain('.funnel{}');
		expect(f.baseSignature()).toBe('s1');
		expect(await f.growBase('<section class="funnel"></section>')).toBe(false);
	});

	it('a consumer with NO loader gets the whole sheet even when a loader fetcher registered a subset first', async () => {
		const loaderFetcher = createThemeFetcher('/palettes/', { styles: fakeLoader() as never });
		await loaderFetcher.ensure('indaco', 'light');
		expect(registered.get('lattice')).toBe('/* floor */');
		const stranger = createThemeFetcher('/palettes/');
		await stranger.ensure('indaco', 'light');
		expect(registered.get('lattice')).toBe(FULL);
	});

	it('once the whole sheet is registered a subset never replaces it, and growBase stands down', async () => {
		const styles = fakeLoader();
		const loaderFetcher = createThemeFetcher('/palettes/', { styles: styles as never });
		await createThemeFetcher('/palettes/').ensure('indaco', 'light');
		await loaderFetcher.ensure('indaco', 'light');
		expect(registered.get('lattice')).toBe(FULL);
		expect(await loaderFetcher.growBase('<section class="funnel"></section>')).toBe(false);
		expect(styles.ensureFor).not.toHaveBeenCalled();
		expect(registered.get('lattice')).toBe(FULL);
		expect(loaderFetcher.baseSignature()).toBe('f');
	});

	it('loads the whole sheet when the loader says the slides need most of it, then stands down', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		expect(await f.growBase('<section class="everything"></section>')).toBe(true);
		expect(registered.get('lattice')).toBe(FULL);
		expect(f.baseSignature()).toBe('f');
		expect(await f.growBase('<section class="funnel"></section>')).toBe(false);
	});

	it('reports the render stale when a whole sheet lands while the modules are fetching', async () => {
		const styles = fakeLoader();
		let release: () => void = () => {};
		styles.ensureFor.mockImplementation(
			() =>
				new Promise((resolve) => {
					release = () => resolve('grew');
				}),
		);
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		const startedUnder = f.baseVersion();
		const pending = f.growBase('<section class="funnel"></section>', startedUnder);
		await createThemeFetcher('/palettes/').ensure('indaco', 'light'); // a stranger demands the whole sheet
		release();
		expect(await pending).toBe(true); // the caller must take the new sheet, not paint the floor's
		expect(registered.get('lattice')).toBe(FULL);
	});

	it('reports the render stale when another render registered a base after it began, even with nothing new to load', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		const startedUnder = f.baseVersion();
		expect(await f.growBase('<section class="funnel"></section>')).toBe(true); // a concurrent render grew the base
		expect(await f.growBase('<section class="funnel"></section>', startedUnder)).toBe(true);
		expect(await f.growBase('<section class="funnel"></section>', f.baseVersion())).toBe(false);
	});

	it('falls back to the whole sheet when the loader cannot start (index 404)', async () => {
		const styles = fakeLoader();
		styles.ready.mockRejectedValue(new Error('style index (404)'));
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		expect(registered.get('lattice')).toBe(FULL);
	});

	it('falls back to the whole sheet when a scan cannot complete', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		styles.ensureFor.mockRejectedValue(new Error('style module card (503)'));
		expect(await f.growBase('<section></section>')).toBe(true);
		expect(registered.get('lattice')).toBe(FULL);
	});
});

// The build tokenizes lattice.css once (sync-playground-assets.mjs) and the page swaps in its
// themeBase (#3644). The prepared path must hand back EXACTLY the bytes the runtime rewrite does,
// and a missing or broken prepared copy must fall back to the original, never to a wrong sheet.
describe('build-prepared theme font paths', () => {
	const css =
		'/* url(fonts/example.woff2) */' +
		'@font-face{src:url(fonts/body.woff2)}@font-face{src:url("fonts/KaTeX_Main.woff2")}' +
		".x{background:url(../img/test.webp);content:\"url(fonts/leave.woff2)\"}@font-face{src:url('fonts/head.woff2') format('woff2')}";
	const base = '/lattice/playground/v/test/palettes/';

	beforeEach(() => __resetThemeFetcherCache());
	afterEach(() => vi.unstubAllGlobals());

	it('materializes to the runtime rewrite, byte for byte, leaving comments and strings alone', () => {
		const out = materializeThemeFontUrls(prepareThemeFontUrls(css), base);
		expect(out).toBe(rewriteThemeFontUrls(css, base));
		expect(out).toContain(`url(${base}fonts/body.woff2)`);
		expect(out).toContain('/lattice/playground/v/test/katex/fonts/KaTeX_Main.woff2');
		expect(out).toContain('/* url(fonts/example.woff2) */');
		expect(out).toContain('url(fonts/leave.woff2)');
	});

	it('refuses CSS that already holds the reserved prefix, or has no font URL to prepare', () => {
		expect(() => prepareThemeFontUrls(prepareThemeFontUrls(css))).toThrow(/reserved/);
		expect(() => prepareThemeFontUrls('.x{color:red}')).toThrow(/no font URLs/);
		expect(() => materializeThemeFontUrls(css, base)).toThrow(/unprepared/);
	});

	it.each([
		['served', () => new Response(prepareThemeFontUrls(css)), [PREPARED_THEME_FILE]],
		['missing (404)', () => new Response('', { status: 404 }), [PREPARED_THEME_FILE, 'lattice.css']],
		['unprepared bytes', () => new Response(css), [PREPARED_THEME_FILE, 'lattice.css']],
	])('fetch("lattice") with the prepared copy %s equals the runtime rewrite', async (_label, prepared, requested) => {
		const fetchTheme = vi.fn(async (url: string) => (url === base + PREPARED_THEME_FILE ? prepared() : new Response(css)));
		vi.stubGlobal('fetch', fetchTheme);
		expect(await createThemeFetcher(base).fetch('lattice')).toBe(rewriteThemeFontUrls(css, base));
		expect(fetchTheme.mock.calls.map(([url]) => url)).toEqual(requested.map((f) => base + f));
	});

	it('fetches a palette directly, never through a prepared copy', async () => {
		const fetchTheme = vi.fn(async (_url: string) => new Response('.p{color:var(--x)}'));
		vi.stubGlobal('fetch', fetchTheme);
		await createThemeFetcher(base).fetch('cuoio');
		expect(fetchTheme.mock.calls.map(([url]) => url)).toEqual([base + 'cuoio.css']);
	});
});

// The staged preview sheet (sync-playground-assets.mjs `composePreviewSheet`) must be the sheet the runtime
// would compose from what it registers: the materialized base with KaTeX's faces stripped, and the palette
// with its font URLs rewritten (theme-fetch.ts `ensure`). Real dist/ bytes, the engine's own ThemeStore.
describe('the build-composed default preview sheet', () => {
	it('equals the runtime composition of the default deck, byte for byte', async () => {
		const { readFileSync } = await import('node:fs');
		const { createRequire } = await import('node:module');
		const { ThemeStore } = createRequire(import.meta.url)('../../../lib/engine/themes.js');
		const root = new URL('../../../dist/', import.meta.url);
		const latticeMin = readFileSync(new URL('lattice-min.css', root), 'utf8');
		const cuoioMin = readFileSync(new URL('palettes-min/cuoio-min.css', root), 'utf8');
		const base = '/playground/v/0123456789ab/palettes/';
		const staged = materializeThemeFontUrls(composePreviewSheet(ThemeStore, prepareThemeFontUrls(latticeMin), cuoioMin), base);
		const runtime = new ThemeStore();
		runtime.add('lattice', stripPluginFaces(rewriteThemeFontUrls(latticeMin, base)));
		runtime.add('cuoio', rewriteThemeFontUrls(cuoioMin, base));
		expect(staged).toBe(runtime.cssFor('cuoio', undefined));
	});
});
