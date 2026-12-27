// The light newcomer bake carries no sheet: it names the build-composed preview sheet, studio.astro's head seed
// fetches that file beside the bake, preview-sheet.ts takes the seed's fetch instead of a second one, and
// `takeNewcomerBake` puts the text back before the renderer sees the bake.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetPreviewSheets, preparePreviewCss } from '@/lib/preview-sheet';
import { materializeThemeFontUrls } from '@/lib/theme-font-urls.mjs';
import type { NewcomerBake } from '@/playground/single-slide-render';

const THEME_BASE = '/playground/v/abc/palettes/';
const SHEET_URL = `${THEME_BASE}cuoio.preview-default.css`;
// A prepared template names its fonts under the build's prefix; the sheet puts this theme base in its place.
const TEMPLATE = "@font-face{src:url('/__feybon_theme_font_build__/palettes/fonts/a.woff2')}";
const SHEET = materializeThemeFontUrls(TEMPLATE, THEME_BASE);
// The same sheet with its addresses absolute, which the renderer's shared Blob stylesheet needs.
const ABSOLUTE = materializeThemeFontUrls(TEMPLATE, `${location.origin}${THEME_BASE}`);
const NETWORK = "@font-face{src:url('/__feybon_theme_font_build__/palettes/fonts/net.woff2')}";

const bake = (extra: Partial<NewcomerBake> = {}): NewcomerBake =>
	({
		v: 1,
		src: '1:a',
		slideIndex: 0,
		palette: 'cuoio',
		flags: 'LI',
		runtimeUrl: '/playground/v/abc/feybon-runtime.js',
		write: { html: '<section></section>', css: '', mode: 'light', drawn: true, geom: {}, extraCss: '' },
		host: { frameSig: 'f', restyleSig: 'r', frameCss: { extraCss: '', themeCss: '' }, shownSlide: { index: 0, key: null } },
		...extra,
	}) as unknown as NewcomerBake;

// A fresh module per test: `takeNewcomerBake` remembers what it took for the page's lifetime.
async function take() {
	vi.resetModules();
	return (await import('./newcomer-bake')).takeNewcomerBake();
}

describe('the light newcomer bake and its seeded sheet', () => {
	let fetchSpy: ReturnType<typeof vi.fn>;
	beforeEach(() => {
		__resetPreviewSheets();
		fetchSpy = vi.fn(async () => new Response(NETWORK, { status: 200 }));
		vi.stubGlobal('fetch', fetchSpy);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		window.__studioBake = undefined;
		window.__studioPreparedSheet = undefined;
	});

	it('takes the seed fetch once, and fetches nothing else', async () => {
		window.__studioPreparedSheet = Promise.resolve(TEMPLATE);
		const first = await preparePreviewCss(THEME_BASE);
		expect(first?.css).toBe(SHEET);
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(window.__studioPreparedSheet).toBeUndefined();
	});

	it('fetches the sheet itself when the head seeded none', async () => {
		const sheet = await preparePreviewCss(THEME_BASE);
		expect(sheet?.css).toBe(materializeThemeFontUrls(NETWORK, THEME_BASE));
		expect(fetchSpy).toHaveBeenCalledWith(SHEET_URL);
	});

	it('hands the renderer a bake with the sheet put back', async () => {
		window.__studioPreparedSheet = Promise.resolve(TEMPLATE);
		window.__studioBake = Promise.resolve(bake({ sheet: { themeBase: THEME_BASE } }));
		const got = await (await take());
		expect(got?.write.css).toBe(SHEET);
		expect(got?.absoluteCss, 'the renderer would read the whole sheet again to make this').toBe(ABSOLUTE);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('puts back the sheet and its tail (the one rule of the dark twin) for a dark bake', async () => {
		const RULE = 'article.feybon > :where(section):not([\\20 root]){color-scheme:dark}';
		window.__studioPreparedSheet = Promise.resolve(TEMPLATE);
		window.__studioBake = Promise.resolve(bake({ sheet: { themeBase: THEME_BASE, tail: RULE }, write: { ...bake().write, mode: 'dark' } as NewcomerBake['write'] }));
		const got = await (await take());
		expect(got?.write.css).toBe(SHEET + RULE);
		expect(got?.absoluteCss).toBe(ABSOLUTE);
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('adopts nothing when the named sheet will not load', async () => {
		window.__studioPreparedSheet = Promise.resolve(null);
		window.__studioBake = Promise.resolve(bake({ sheet: { themeBase: THEME_BASE } }));
		expect(await (await take())).toBeNull();
	});

	it('passes a bake that carries its own sheet through untouched', async () => {
		const dark = bake({ write: { ...bake().write, css: 'inline', mode: 'dark' } as NewcomerBake['write'] });
		window.__studioBake = Promise.resolve(dark);
		expect(await (await take())).toBe(dark);
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});
