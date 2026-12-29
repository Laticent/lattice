// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cssTokensLib from '../../../lib/core/css-tokens.js';
import packedBase from '../../../lib/engine/packed-base.js';
import { __resetThemeFetcherCache, createThemeFetcher } from './theme-fetch';
import { absoluteThemeUrls, FACED_PLUGINS, materializeThemeFontUrls, PREPARED_SHEETS, PREPARED_THEME_FILE, preparePackedBase, prepareThemeFontUrls, rewriteThemeFontUrls, stripPluginFaces } from './theme-font-urls.mjs';

// Regression guard for the multi-level theme @import closure. The engine's
// resolveThemeImports only inlines an import whose target is already REGISTERED,
// so a chain like a11y-deuteranopia → a11y-base → onyx → feybon renders
// STRIPPED unless the fetcher registers every link. (The bug: only feybon +
// the picked theme were registered, so a11y-base/onyx were missing and the
// @import was dropped — the a11y machinery vanished in the Drawing Board.)

// Minimal theme graph mirroring the real chain — in the MINIFIED form the client
// actually fetches (dist/palettes-min/*-min.css), where the minifier drops the space
// after @import (`@import"a11y-base"`). The closure recursion must match that, or
// it silently registers nothing past the picked theme → stripped render.
const GRAPH: Record<string, string> = {
	'feybon.css': '/* @theme feybon */section{}',
	'a11y-deuteranopia.css': '/* @theme a11y-deuteranopia */@import"a11y-base";:root{--pass:#004982}',
	// Banner comment deliberately contains a literal `@import 'a11y-base'` (prose
	// describing itself) — the real trap that deadlocked the recursion. The scan
	// must strip comments, so the only real dep here is onyx.
	'a11y-base.css': "/* @theme a11y-base — carries @theme only so the engine resolves @import 'a11y-base' */@import\"onyx\";:root{--cat-1-pale:#e8e8e8}",
	'onyx.css': '/* @theme onyx */@import"feybon";:root{--bg:#fff}',
	'indaco.css': "/* @theme indaco */@import'feybon';:root{--accent:#36c}",
};

/** A page whose engine keeps what it is given in `registered`, by name. */
function engineHolding(registered: Map<string, string>) {
	(globalThis as unknown as { window: unknown }).window = {
		FeybonPlayground: {
			addThemes: (list: Array<{ name: string; css: string }>) => {
				for (const t of list) registered.set(t.name, t.css);
			},
			hasTheme: (name: string) => registered.has(name),
		},
	};
}

describe('createThemeFetcher — transitive @import closure', () => {
	let registered: Set<string>;

	beforeEach(() => {
		__resetThemeFetcherCache();
		registered = new Set();
		(globalThis as unknown as { window: unknown }).window = {
			FeybonPlayground: {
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

	it('registers the FULL chain for a multi-level theme (a11y-* → a11y-base → onyx → feybon)', async () => {
		const f = createThemeFetcher('/palettes/');
		await f.ensure('a11y-deuteranopia', 'light');
		// Every link must be registered, or the engine drops the @import → stripped render.
		expect([...registered].sort()).toEqual(['a11y-base', 'a11y-deuteranopia', 'feybon', 'onyx']);
	});

	it('still registers a single-level theme (brand → feybon) without over-fetching', async () => {
		const f = createThemeFetcher('/palettes/');
		await f.ensure('indaco', 'light');
		expect(registered.has('indaco')).toBe(true);
		expect(registered.has('feybon')).toBe(true);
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

// Regression guard for #876: feybon.css's @font-face block ships a package-
// relative url(fonts/<file>.woff2) (correct for the npm package, where
// dist/fonts/ sits next to dist/feybon.css) that 404'd wherever the CSS text
// ended up embedded — every consumer inlines it into a <style> with no base
// URL of its own (a srcdoc iframe, the filmstrip), so the relative ref
// resolved against the PARENT PAGE instead of themeBase.
describe('createThemeFetcher — relative font url() rewriting', () => {
	let registeredCss: string[];

	beforeEach(() => {
		__resetThemeFetcherCache();
		registeredCss = [];
		(globalThis as unknown as { window: unknown }).window = {
			FeybonPlayground: {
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

// The engine has ONE `feybon` slot and every consumer on the page renders against whatever is in it.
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
		engineHolding(registered);
		vi.stubGlobal('fetch', (url: string) => {
			const file = url.split('/').pop() as string;
			const body = file === 'feybon.css' ? FULL : file === 'indaco.css' ? "@import'feybon';:root{--a:1}" : null;
			return Promise.resolve({ ok: body != null, status: body != null ? 200 : 404, text: () => Promise.resolve(body ?? '') } as Response);
		});
	});

	it('registers the loader floor instead of fetching the whole sheet', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		expect(registered.get('feybon')).toBe('/* floor */');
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
		expect(registered.get('feybon')).toContain('.funnel{}');
		expect(f.baseSignature()).toBe('s1');
		expect(await f.growBase('<section class="funnel"></section>')).toBe(false);
	});

	it('a consumer with NO loader gets the whole sheet even when a loader fetcher registered a subset first', async () => {
		const loaderFetcher = createThemeFetcher('/palettes/', { styles: fakeLoader() as never });
		await loaderFetcher.ensure('indaco', 'light');
		expect(registered.get('feybon')).toBe('/* floor */');
		const stranger = createThemeFetcher('/palettes/');
		await stranger.ensure('indaco', 'light');
		expect(registered.get('feybon')).toBe(FULL);
	});

	it('once the whole sheet is registered a subset never replaces it, and growBase stands down', async () => {
		const styles = fakeLoader();
		const loaderFetcher = createThemeFetcher('/palettes/', { styles: styles as never });
		await createThemeFetcher('/palettes/').ensure('indaco', 'light');
		await loaderFetcher.ensure('indaco', 'light');
		expect(registered.get('feybon')).toBe(FULL);
		expect(await loaderFetcher.growBase('<section class="funnel"></section>')).toBe(false);
		expect(styles.ensureFor).not.toHaveBeenCalled();
		expect(registered.get('feybon')).toBe(FULL);
		expect(loaderFetcher.baseSignature()).toBe('f');
	});

	it('loads the whole sheet when the loader says the slides need most of it, then stands down', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		expect(await f.growBase('<section class="everything"></section>')).toBe(true);
		expect(registered.get('feybon')).toBe(FULL);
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
		expect(registered.get('feybon')).toBe(FULL);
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
		expect(registered.get('feybon')).toBe(FULL);
	});

	it('falls back to the whole sheet when a scan cannot complete', async () => {
		const styles = fakeLoader();
		const f = createThemeFetcher('/palettes/', { styles: styles as never });
		await f.ensure('indaco', 'light');
		styles.ensureFor.mockRejectedValue(new Error('style module card (503)'));
		expect(await f.growBase('<section></section>')).toBe(true);
		expect(registered.get('feybon')).toBe(FULL);
	});
});

// The build tokenizes feybon.css once (sync-playground-assets.mjs) and the page swaps in its
// themeBase (#3644). The prepared path must hand back EXACTLY the bytes the runtime rewrite does,
// and a missing or broken prepared copy must fall back to the original, never to a wrong sheet.
describe('build-prepared theme font paths', () => {
	const css =
		'/* url(fonts/example.woff2) */' +
		'@font-face{src:url(fonts/body.woff2)}@font-face{src:url("fonts/KaTeX_Main.woff2")}' +
		".x{background:url(../img/test.webp);content:\"url(fonts/leave.woff2)\"}@font-face{src:url('fonts/head.woff2') format('woff2')}";
	const base = '/feybon/playground/v/test/palettes/';

	beforeEach(() => __resetThemeFetcherCache());
	afterEach(() => vi.unstubAllGlobals());

	it('materializes to the runtime rewrite, byte for byte, leaving comments and strings alone', () => {
		const out = materializeThemeFontUrls(prepareThemeFontUrls(css), base);
		expect(out).toBe(rewriteThemeFontUrls(css, base));
		expect(out).toContain(`url(${base}fonts/body.woff2)`);
		expect(out).toContain('/feybon/playground/v/test/katex/fonts/KaTeX_Main.woff2');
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
		['missing (404)', () => new Response('', { status: 404 }), [PREPARED_THEME_FILE, 'feybon.css']],
		['unprepared bytes', () => new Response(css), [PREPARED_THEME_FILE, 'feybon.css']],
	])('fetch("feybon") with the prepared copy %s equals the runtime rewrite', async (_label, prepared, requested) => {
		const fetchTheme = vi.fn(async (url: string) => (url === base + PREPARED_THEME_FILE ? prepared() : new Response(css)));
		vi.stubGlobal('fetch', fetchTheme);
		expect(await createThemeFetcher(base).fetch('feybon')).toBe(rewriteThemeFontUrls(css, base));
		expect(fetchTheme.mock.calls.map(([url]) => url)).toEqual(requested.map((f) => base + f));
	});

	it('fetches a palette directly, never through a prepared copy', async () => {
		const fetchTheme = vi.fn(async (_url: string) => new Response('.p{color:var(--x)}'));
		vi.stubGlobal('fetch', fetchTheme);
		await createThemeFetcher(base).fetch('cuoio');
		expect(fetchTheme.mock.calls.map(([url]) => url)).toEqual([base + 'cuoio.css']);
	});
});

// The live preview (single-slide-render.ts) composes from the packed base the docs build stages, never from the whole one.
describe('a live fetcher', () => {
	const base = '/playground/v/test/palettes/';
	const RAW = '@font-face{src:url(fonts/body.woff2)}@font-face{src:url(fonts/KaTeX_Main.woff2)}section{color:red}';
	const packed = (tag: string) => prepareThemeFontUrls(`${RAW}.${tag}{}`);
	const FILES: Record<string, string> = {
		'feybon.packed.css': packed('plain'),
		'feybon.packed-panes.css': packed('panes'),
		[PREPARED_THEME_FILE]: packed('whole'),
		'indaco.css': "@import'feybon';:root{--accent:#36c}",
		'indaco-dark.css': "@import'indaco';:root{color-scheme:dark}",
		'ardesia.css': "@import'feybon';:root{--accent:#111}",
	};
	let registered: Map<string, string>;
	let requested: string[];
	let missing: Set<string>;

	beforeEach(() => {
		__resetThemeFetcherCache();
		registered = new Map();
		requested = [];
		missing = new Set();
		engineHolding(registered);
		vi.stubGlobal('fetch', async (url: string) => {
			const file = url.split('/').pop() as string;
			requested.push(file);
			return FILES[file] === undefined || missing.has(file) ? new Response('', { status: 404 }) : new Response(FILES[file]);
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	it('registers the packed base and the palette, and never asks for the whole base', async () => {
		await createThemeFetcher(base, { live: true }).ensure('indaco', 'dark');
		expect([...registered.keys()].sort()).toEqual(['feybon:packed', 'indaco', 'indaco-dark']);
		expect(requested.sort()).toEqual(['feybon.packed.css', 'indaco-dark.css', 'indaco.css']);
		expect(registered.get('feybon:packed')).toContain(`url(${base}fonts/body.woff2)`);
	});

	it('registers the pane base for a deck that may hold panes, and only that one', async () => {
		await createThemeFetcher(base, { live: true }).ensure('indaco', 'light', true);
		expect(registered.get('feybon:packed-panes')).toContain('.panes{}');
		expect(registered.has('feybon:packed')).toBe(false);
	});

	it('a second palette fetches its own file and nothing else', async () => {
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensure('indaco', 'light');
		requested = [];
		await themes.ensure('ardesia', 'light');
		expect(requested).toEqual(['ardesia.css']);
	});

	it('adds a plugin’s faces to the packed base, and says so only once they are registered', async () => {
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensure('indaco', 'light');
		expect(registered.get('feybon:packed')).not.toContain('KaTeX');
		const pending = themes.ensurePluginFaces(FACED_PLUGINS);
		expect(themes.pluginFacesActive()).toBe('');
		await pending;
		expect(registered.get('feybon:packed')).toContain('/playground/v/test/katex/fonts/KaTeX_Main.woff2');
		expect(themes.pluginFacesActive()).toBe(FACED_PLUGINS.join(','));
		expect(registered.has('feybon')).toBe(false);
	});

	it('falls back to the whole base when the packed one cannot load', async () => {
		missing.add('feybon.packed.css');
		await createThemeFetcher(base, { live: true }).ensure('indaco', 'light');
		expect(registered.get('feybon')).toContain('.whole{}');
	});

	it('makes the pane base from the plain one it holds, once, and downloads nothing for it', async () => {
		const addPaneTwins = vi.fn((css: string) => `${css}.twins{}`);
		Object.assign(window.FeybonPlayground as object, { addPaneTwins });
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensure('indaco', 'light');
		requested = [];
		themes.prefetchLive('indaco', 'light', true);
		await themes.ensure('indaco', 'light', true);
		expect(registered.get('feybon:packed-panes')).toBe(`${registered.get('feybon:packed')}.twins{}`);
		// Asked again: nothing is made or registered again, so the engine keeps the sheets it composed.
		registered.set('feybon:packed-panes', 'kept');
		await themes.ensure('indaco', 'light', true);
		expect(registered.get('feybon:packed-panes')).toBe('kept');
		expect(addPaneTwins).toHaveBeenCalledTimes(1);
		expect(requested).toEqual([]);
		// A plugin's fonts wanted since: made again, with them.
		await themes.ensurePluginFaces(FACED_PLUGINS, true);
		expect(registered.get('feybon:packed-panes')).toContain('KaTeX_Main');
	});

	it('makes the pane base once for calls that wait together', async () => {
		const addPaneTwins = vi.fn((css: string) => css);
		Object.assign(window.FeybonPlayground as object, { addPaneTwins });
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensureBase();
		await Promise.all([themes.ensureBase(true), themes.ensureBase(true), themes.ensureBase(true)]);
		expect(addPaneTwins).toHaveBeenCalledTimes(1);
	});

	it('does not wait for a pane file that never answers once the plain base is here', async () => {
		Object.assign(window.FeybonPlayground as object, { addPaneTwins: (css: string) => `${css}.twins{}` });
		const themes = createThemeFetcher(base, { live: true });
		themes.prefetchLive('indaco', 'light', true, new Promise(() => {}));
		await themes.ensureBase();
		await themes.ensureBase(true);
		expect(registered.get('feybon:packed-panes')).toContain('.twins{}');
	});

	it('makes the pane base from the plain one after an earlier download of it failed for good', async () => {
		Object.assign(window.FeybonPlayground as object, { addPaneTwins: (css: string) => `${css}.twins{}` });
		missing.add('feybon.packed-panes.css');
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensureBase(true);
		await themes.ensureBase();
		await themes.ensureBase(true);
		expect(registered.get('feybon:packed-panes')).toContain('.twins{}');
	});

	it('takes the whole base for a pane deck when it holds no plain one', async () => {
		Object.assign(window.FeybonPlayground as object, { addPaneTwins: (css: string) => css });
		missing.add('feybon.packed-panes.css');
		await createThemeFetcher(base, { live: true }).ensure('indaco', 'light', true);
		expect(registered.get('feybon')).toContain('.whole{}');
		expect(registered.has('feybon:packed-panes')).toBe(false);
	});

	it('adds the plain base beside the pane one, and changes nothing when it cannot load', async () => {
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensure('indaco', 'light', true);
		missing.add('feybon.packed.css');
		await themes.addPlainBase();
		expect([...registered.keys()].sort()).toEqual(['feybon:packed-panes', 'indaco']);
		__resetThemeFetcherCache();
		missing.clear();
		requested.length = 0;
		await createThemeFetcher(base, { live: true }).addPlainBase();
		expect(registered.get('feybon:packed')).toContain('.plain{}');
		expect(requested).toEqual(['feybon.packed.css']);
	});

	it('brings the whole base beside the packed one for a saved theme with broken CSS, and says when it is in', async () => {
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensureBase();
		const before = themes.pluginFacesActive();
		await new Promise<void>((landed) => themes.ensureWrittenBase(landed));
		expect(registered.get('feybon')).toContain('.whole{}');
		expect(registered.get('feybon:packed')).toContain('.plain{}');
		expect(themes.pluginFacesActive()).toBe(before);
		const again = vi.fn();
		themes.ensureWrittenBase(again);
		await themes.ensureBase();
		expect(again, 'already in: nothing to draw again').not.toHaveBeenCalled();
	});

	it('marks a slide drawn without the whole base, so it is not served once that is in', async () => {
		missing.add(PREPARED_THEME_FILE);
		const themes = createThemeFetcher(base, { live: true });
		await themes.ensureBase();
		const before = themes.pluginFacesActive();
		const landed = vi.fn();
		themes.ensureWrittenBase(landed);
		expect(themes.pluginFacesActive()).not.toBe(before);
		await expect(themes.fetch('feybon')).rejects.toThrow();
		expect(landed).not.toHaveBeenCalled();
	});

	it('still fails when no base was ever loaded', async () => {
		missing = new Set(['feybon.packed.css', 'feybon.packed-panes.css', PREPARED_THEME_FILE]);
		await expect(createThemeFetcher(base, { live: true }).ensure('indaco', 'light', true)).rejects.toThrow('404');
	});

	it('takes the packed base the page’s head already started, and fetches it when that failed', async () => {
		const file = PREPARED_SHEETS[packedBase.PACKED_PANE_BASE].file;
		const asked = () => requested.filter((u) => u.endsWith(file)).length;
		const text = "/*seeded*/@font-face{src:url('/__feybon_theme_font_build__/palettes/fonts/a.woff2')}";
		const fetcher = createThemeFetcher(base, { live: true });
		fetcher.prefetchLive('indaco', 'light', true, Promise.resolve(text));
		expect(await fetcher.fetch(packedBase.PACKED_PANE_BASE)).toBe(materializeThemeFontUrls(text, base));
		expect(asked()).toBe(0);
		__resetThemeFetcherCache();
		const again = createThemeFetcher(base, { live: true });
		again.prefetchLive('indaco', 'light', true, Promise.resolve(null));
		await again.fetch(packedBase.PACKED_PANE_BASE);
		expect(asked()).toBe(1);
	});

	it('leaves an export its own base: the same page, a fetcher that is not live', async () => {
		await createThemeFetcher(base, { live: true }).ensure('indaco', 'light');
		await createThemeFetcher(base).ensure('indaco', 'light');
		expect(registered.get('feybon')).toContain('.whole{}');
	});
});

// The sheets the build stages (sync-playground-assets.mjs) must be the ones the page would make for itself from what it
// registers. Real dist/ bytes, the engine's own code.
describe('the build-prepared sheets', async () => {
	const { readFileSync, readdirSync } = await import('node:fs');
	const { createRequire } = await import('node:module');
	const require = createRequire(import.meta.url);
	const { ThemeStore } = require('../../../lib/engine/themes.js');
	const engineCss = require('../../../lib/engine/css.js');
	const root = new URL('../../../dist/', import.meta.url);
	const feybonMin = readFileSync(new URL('feybon-min.css', root), 'utf8');
	const palette = (name: string) => readFileSync(new URL(`palettes-min/${name}-min.css`, root), 'utf8');
	const base = '/playground/v/0123456789ab/palettes/';

	it.each(Object.entries(PREPARED_SHEETS).filter(([, s]) => s.packed))('%s is the base packed, with or without a plugin’s faces', (_name, { packed }) => {
		const staged = materializeThemeFontUrls(preparePackedBase(engineCss, prepareThemeFontUrls(feybonMin), packed as object), base);
		const opts = { panes: packed?.panes ? engineCss.EVERY_PANE : null };
		const raw = rewriteThemeFontUrls(feybonMin, base);
		expect(staged === engineCss.packBase(raw, opts)).toBe(true);
		expect(stripPluginFaces(staged) === engineCss.packBase(stripPluginFaces(raw), opts)).toBe(true);
	});

	// The newcomer bake carries only the text around the base (scripts/bake-studio-newcomer.mjs), which needs the base in one piece.
	it.each(['cuoio', 'cuoio-dark'])('the %s sheet of a deck with panes holds the packed base once, whole', (name) => {
		const packed = stripPluginFaces(materializeThemeFontUrls(preparePackedBase(engineCss, prepareThemeFontUrls(feybonMin), { panes: true }), base));
		const store = new ThemeStore();
		store.add(packedBase.PACKED_PANE_BASE, packed);
		for (const n of ['cuoio', 'cuoio-dark']) store.add(n, palette(n));
		expect(store.cssFor(name, undefined, { live: 'panes' }).split(packed)).toHaveLength(2);
	});

	// `absoluteThemeUrls` rewrites one known path, so it is right only while a composed sheet holds no other relative URL.
	it('absoluteThemeUrls leaves no relative URL in any shipped palette’s sheet, and changes nothing else', () => {
		const page = 'https://studio.test/studio/';
		const names = readdirSync(new URL('palettes-min/', root)).filter((f) => f.endsWith('-min.css')).map((f) => f.slice(0, -8));
		const store = new ThemeStore();
		store.add('feybon', rewriteThemeFontUrls(feybonMin, base));
		for (const n of names) store.add(n, palette(n));
		const urls = (css: string) => cssTokensLib.cssUrls(css).map((u: { value: string }) => u.value);
		expect(names.length).toBeGreaterThanOrEqual(30);
		for (const n of names) expect(urls(palette(n)).filter((u: string) => !/^(?:data:|#)/i.test(u)), n).toEqual([]);
		const sheet = store.cssFor('a11y-deuteranopia', undefined);
		const out = absoluteThemeUrls(sheet, base, page);
		expect(urls(out)).toEqual(urls(sheet).map((u: string) => (/^(?:data:|#)/i.test(u) ? u : new URL(u, page).href)));
		expect(out.replaceAll('https://studio.test/', '/') === sheet).toBe(true);
	});

	it.each(['palettes/', '/palettes/', '//cdn.test/palettes/'])('absoluteThemeUrls refuses the theme base %s, whose root would match other text', (themeBase) => {
		expect(() => absoluteThemeUrls('a{color:var(--x);b:url(//cdn/x)}', themeBase, 'https://x.test/a/')).toThrow('not an absolute path');
	});

	it('absoluteThemeUrls leaves a theme base that is absolute already, and text that only looks like a URL', () => {
		const css = `a{b:url(${base}fonts/x.woff2);c:url("${base}fonts/y.woff2");content:"see ${base}fonts/x.woff2"}`;
		expect(absoluteThemeUrls(css, base, 'https://x.test/a/')).toBe(`a{b:url(https://x.test${base}fonts/x.woff2);c:url("https://x.test${base}fonts/y.woff2");content:"see ${base}fonts/x.woff2"}`);
		const absolute = `https://cdn.test${base}`;
		expect(absoluteThemeUrls(`a{b:url(${absolute}fonts/x.woff2)}`, absolute, 'https://x.test/')).toBe(`a{b:url(${absolute}fonts/x.woff2)}`);
	});
});
