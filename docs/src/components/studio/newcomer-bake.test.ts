// The newcomer bake carries only what its sheet adds to the packed base, and `takeNewcomerBake` puts the base back between
// before the renderer sees the bake. studio-boot-theme.test.ts covers handing over the head seed's fetch of that base.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { materializeThemeFontUrls } from '@/lib/theme-font-urls.mjs';
import type { NewcomerBake } from '@/playground/single-slide-render';

const THEME_BASE = '/playground/v/abc/palettes/';
const SHEET_URL = `${THEME_BASE}feybon.packed-panes.css`;
// The staged base names its fonts under the build's prefix; the sheet puts this theme base in its place.
const STAGED = "@font-face{src:url('/__feybon_theme_font_build__/palettes/fonts/a.woff2')}";
const SHEET = { themeBase: THEME_BASE, head: '/*head*/', tail: '/*tail*/' };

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

describe('the newcomer bake and its sheet', () => {
	let fetchSpy: ReturnType<typeof vi.fn>;
	beforeEach(() => {
		fetchSpy = vi.fn(async () => new Response(STAGED, { status: 200 }));
		vi.stubGlobal('fetch', fetchSpy);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		window.__studioBake = undefined;
	});

	it('puts the packed base back between the head and the tail the bake carries', async () => {
		window.__studioBake = Promise.resolve(bake({ sheet: SHEET }));
		const got = await (await take());
		expect(got?.write.css).toBe(`/*head*/${materializeThemeFontUrls(STAGED, THEME_BASE)}/*tail*/`);
		expect(fetchSpy.mock.calls).toEqual([[SHEET_URL]]);
	});

	it('leaves out the plugin faces the first render leaves out, so both make one sheet', async () => {
		const faces = "@font-face{font-family:KaTeX_Main;src:url('/__feybon_theme_font_build__/katex/fonts/KaTeX_Main-Regular.woff2')}";
		fetchSpy.mockImplementation(async () => new Response(STAGED + faces, { status: 200 }));
		window.__studioBake = Promise.resolve(bake({ sheet: SHEET }));
		expect((await (await take()))?.write.css).not.toContain('KaTeX_Main');
	});

	it('adopts nothing when the base will not load', async () => {
		fetchSpy.mockImplementation(async () => new Response('', { status: 503 }));
		window.__studioBake = Promise.resolve(bake({ sheet: SHEET }));
		expect(await (await take())).toBeNull();
	});

	it('passes a bake that carries its own sheet through untouched', async () => {
		const whole = bake({ write: { ...bake().write, css: 'inline' } as NewcomerBake['write'] });
		window.__studioBake = Promise.resolve(whole);
		expect(await (await take())).toBe(whole);
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});
