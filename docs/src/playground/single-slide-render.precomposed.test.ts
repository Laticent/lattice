/**
 * THE PRECOMPOSED PREVIEW SHEET, host side (#3644). The focused preview of a default deck asks the
 * engine to render with the build-composed sheet instead of fetching and registering feybon.css and
 * the palette. The engine decides (test/unit/engine/precomposed-preview.test.js); what is tested here
 * is that the host takes the sheet only when the engine used it, and otherwise renders the normal way.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ensure = vi.fn(async () => {});
const themeFetch = vi.fn(async (_name: string) => '');
vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn() }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: themeFetch }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));
// A pass-through spy: the real renderer, counted, so a test can say how many times a host built one.
vi.mock('../lib/preview-sheet', async (importOriginal) => {
	const real = await importOriginal<typeof import('../lib/preview-sheet')>();
	return { ...real, previewRenderer: vi.fn(real.previewRenderer) };
});

import { __resetPreviewSheets, previewRenderer } from '../lib/preview-sheet';
import { renderMarkdown } from '../lib/render-engine';
import { PREPARED_PREVIEW_FILE, prepareThemeFontUrls } from '../lib/theme-font-urls.mjs';
import { clearDeckMemo, clearSanitizeMemo, clearSliceCache, createSingleSlideRenderer } from './single-slide-render';

const opts = { themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' };
const engine = () => renderMarkdown as unknown as ReturnType<typeof vi.fn>;
const DECK = '# Quarterly review\n\nRevenue grew.\n';
const TEMPLATE = prepareThemeFontUrls('@font-face{src:url(fonts/body.woff2)}');
const SHEET_CSS = '@font-face{src:url(https://x/palettes/fonts/body.woff2)}';
// The sheet request, as the network would answer it; every other request is not this test's.
const sheetFetch = vi.fn(async (url: string) => (url === opts.themeBase + PREPARED_PREVIEW_FILE ? new Response(TEMPLATE) : new Response('', { status: 404 })));
const serve = (ok: boolean) => sheetFetch.mockImplementation(async (url: string) => (ok && url === opts.themeBase + PREPARED_PREVIEW_FILE ? new Response(TEMPLATE) : new Response('', { status: 404 })));
const sheetRequests = () => sheetFetch.mock.calls.filter(([u]) => u.endsWith(PREPARED_PREVIEW_FILE)).length;

beforeEach(() => {
	(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
		observe() {}
		unobserve() {}
		disconnect() {}
	};
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: () => false, addThemes: () => {} };
	document.documentElement.setAttribute('data-palette', 'cuoio');
	document.documentElement.setAttribute('data-mode', 'light');
	__resetPreviewSheets();
	sheetFetch.mockClear();
	(previewRenderer as unknown as ReturnType<typeof vi.fn>).mockClear();
	vi.stubGlobal('fetch', sheetFetch);
	ensure.mockClear();
	themeFetch.mockClear();
	engine().mockReset();
	clearDeckMemo();
	clearSliceCache();
	clearSanitizeMemo();
	document.body.innerHTML = '';
});

async function render(focused: boolean, extraCss?: string) {
	const host = document.createElement('figure');
	document.body.appendChild(host);
	return createSingleSlideRenderer(opts).renderInto(host, DECK, false, undefined, undefined, undefined, extraCss, {
		slideIndex: 0,
		slideCount: 1,
		slideMarkdown: DECK,
		focused,
	});
}

/** The engine as the real one behaves: it returns the sheet it was handed when it accepts it. */
const accepting = async (_pg: unknown, _src: string, _theme: string, o: { preparedPreviewCss?: { css: string } }) => ({
	html: '<article class="feybon"><section id="1"><h1>Quarterly review</h1></section></article>',
	css: o?.preparedPreviewCss?.css ?? '/* composed */',
});

describe('the precomposed preview sheet', () => {
	it('renders once from the sheet, with no theme registration, when the engine accepts it', async () => {
		serve(true);
		engine().mockImplementation(accepting);
		const out = await render(true);
		expect(out.ok).toBe(true);
		expect(engine()).toHaveBeenCalledTimes(1);
		expect(engine().mock.calls[0][3]).toMatchObject({ preparedPreviewCss: { css: SHEET_CSS } });
		expect(ensure).not.toHaveBeenCalled();
	});

	it('keeps the fast path for a deck with author CSS (a photo or code stamp), which never changes the theme CSS', async () => {
		serve(true);
		engine().mockImplementation(accepting);
		await render(true, '.feybon img[data-asset="bench-0"]{object-position:50% 50%}');
		expect(engine()).toHaveBeenCalledTimes(1);
		expect(engine().mock.calls[0][3]).toMatchObject({ preparedPreviewCss: { css: SHEET_CSS } });
		expect(ensure).not.toHaveBeenCalled();
	});

	it('registers the themes and renders again the normal way when the engine declines', async () => {
		serve(true);
		engine().mockImplementation(async (...a: Parameters<typeof accepting>) => ({ ...(await accepting(...a)), css: '/* composed */' }));
		await render(true);
		expect(ensure).toHaveBeenCalledTimes(1);
		expect(engine()).toHaveBeenCalledTimes(2);
		expect(engine().mock.calls[1][3]).not.toHaveProperty('preparedPreviewCss');
	});

	it('renders the normal way when the sheet cannot load', async () => {
		serve(false);
		engine().mockImplementation(accepting);
		await render(true);
		expect(ensure).toHaveBeenCalledTimes(1);
		expect(engine()).toHaveBeenCalledTimes(1);
		expect(engine().mock.calls[0][3]).not.toHaveProperty('preparedPreviewCss');
	});

	it('builds the precomposed renderer once per renderer, not once per render', async () => {
		// While the engine accepts the sheet no theme is ever registered, so EVERY render of a default deck takes this
		// path. Building the renderer per render re-issued a dynamic import each time, and an import() settles on a
		// later task: 20 to 60 ms of waiting per rail click at 4x CPU (studio-preview-perf.spec.ts, PR #3645).
		serve(true);
		engine().mockImplementation(accepting);
		const renderer = createSingleSlideRenderer(opts);
		const slides = ['# One\n', '# Two\n', '# Three\n'];
		const deck = slides.join('\n---\n\n');
		for (const [i, slide] of slides.entries()) {
			// A host per render: jsdom never loads a frame, so a second render on one host waits out its document. The
			// cache under test is the renderer's, which every host shares.
			const host = document.createElement('figure');
			document.body.appendChild(host);
			const out = await renderer.renderInto(host, deck, false, undefined, undefined, undefined, undefined, { slideIndex: i, slideCount: 3, slideMarkdown: slide, focused: true });
			expect(out.ok).toBe(true);
		}
		expect(engine()).toHaveBeenCalledTimes(3);
		for (const call of engine().mock.calls) expect(call[3]).toMatchObject({ preparedPreviewCss: { css: SHEET_CSS } });
		expect(previewRenderer).toHaveBeenCalledTimes(1);
		expect(sheetRequests()).toBe(1);
	});

	it('is never asked for once a host has registered the themes: the engine would decline it', async () => {
		(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: (n: string) => n === 'feybon', addThemes: () => {} };
		engine().mockImplementation(accepting);
		await render(true);
		expect(sheetRequests()).toBe(0);
		expect(engine().mock.calls[0][3]).not.toHaveProperty('preparedPreviewCss');
	});

	it('is never asked for by a preview that is not the focused one', async () => {
		engine().mockImplementation(accepting);
		await render(false);
		document.documentElement.setAttribute('data-mode', 'dark');
		await render(false);
		expect(sheetRequests()).toBe(0);
	});

	it('serves dark mode from the same sheet: the dark twin `cuoio-dark` renders from it, and a mode switch keeps each its own theme', async () => {
		// The engine serves `cuoio-dark` from the Cuoio sheet with its one dark rule after it (lib/engine/index.js "THE
		// DARK TWIN"), so the host keeps a result that starts with the sheet and fetches no palette.
		serve(true);
		const DARK_RULE = 'article.feybon > :where(section):not([\\20 root]){color-scheme:dark}';
		engine().mockImplementation(async (pg: unknown, src: string, theme: string, o: { preparedPreviewCss?: { css: string } }) => {
			const out = await accepting(pg, src, theme, o);
			return theme === 'cuoio-dark' ? { ...out, css: out.css + DARK_RULE } : out;
		});
		const renderer = createSingleSlideRenderer(opts);
		const renderIn = async (mode: 'light' | 'dark') => {
			document.documentElement.setAttribute('data-mode', mode);
			const host = document.createElement('figure');
			document.body.appendChild(host);
			return renderer.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, { slideIndex: 0, slideCount: 1, slideMarkdown: DECK, focused: true });
		};
		for (const mode of ['dark', 'light', 'dark'] as const) expect((await renderIn(mode)).ok, mode).toBe(true);
		expect(engine().mock.calls.map((c) => c[2])).toEqual(['cuoio-dark', 'cuoio', 'cuoio-dark']);
		for (const call of engine().mock.calls) expect(call[3]).toMatchObject({ preparedPreviewCss: { css: SHEET_CSS } });
		expect(ensure).not.toHaveBeenCalled();
		expect(sheetRequests()).toBe(1);
		// One renderer per mode, built once each: not one per render.
		expect(previewRenderer).toHaveBeenCalledTimes(2);
	});

	describe('any other shipped palette', () => {
		const TAIL = '/*@fey-tail 0*/\n.indaco{}';
		const JOINED = `${SHEET_CSS}.indaco{}`;
		const tailUrl = `${opts.themeBase}indaco.preview-tail.css`;
		const serveTail = (ok: boolean) => sheetFetch.mockImplementation(async (url: string) =>
			url === opts.themeBase + PREPARED_PREVIEW_FILE ? new Response(TEMPLATE) : ok && url === tailUrl ? new Response(TAIL) : new Response('', { status: 404 }));

		it('renders from the shared sheet with its own end, with no theme registration, and fetches its own files for the readers', async () => {
			document.documentElement.setAttribute('data-palette', 'indaco');
			serveTail(true);
			engine().mockImplementation(accepting);
			expect((await render(true)).ok).toBe(true);
			expect(engine()).toHaveBeenCalledTimes(1);
			expect(engine().mock.calls[0][2]).toBe('indaco');
			expect(engine().mock.calls[0][3]).toMatchObject({ preparedPreviewCss: { css: JOINED, palette: 'indaco' } });
			expect(ensure).not.toHaveBeenCalled();
			expect(sheetFetch.mock.calls.map(([u]) => u).sort()).toEqual([opts.themeBase + PREPARED_PREVIEW_FILE, tailUrl]);
			expect(themeFetch.mock.calls.map(([n]) => n)).toEqual(['indaco']);
		});

		it('switches palettes in one renderer, each with its own sheet', async () => {
			serveTail(true);
			engine().mockImplementation(accepting);
			const renderer = createSingleSlideRenderer(opts);
			for (const palette of ['cuoio', 'indaco', 'cuoio']) {
				document.documentElement.setAttribute('data-palette', palette);
				const host = document.createElement('figure');
				document.body.appendChild(host);
				expect((await renderer.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, { slideIndex: 0, slideCount: 1, slideMarkdown: DECK, focused: true })).ok).toBe(true);
			}
			const sheets = engine().mock.calls.map((c) => c[3].preparedPreviewCss.css);
			expect(new Set(sheets)).toEqual(new Set([SHEET_CSS, JOINED]));
			expect(sheetRequests()).toBe(1);
		});

		it('renders the normal way when its end cannot load', async () => {
			document.documentElement.setAttribute('data-palette', 'indaco');
			serveTail(false);
			engine().mockImplementation(accepting);
			await render(true);
			expect(ensure).toHaveBeenCalledTimes(1);
			expect(engine().mock.calls[0][3]).not.toHaveProperty('preparedPreviewCss');
		});

		it('renders dark as today where no dark twin ships (the a11y palettes): the palette itself, never a made-up `-dark` name', async () => {
			document.documentElement.setAttribute('data-mode', 'dark');
			engine().mockImplementation(accepting);
			sheetFetch.mockImplementation(async (url: string) => (url.endsWith(PREPARED_PREVIEW_FILE) ? new Response(TEMPLATE) : new Response(TAIL)));
			for (const [palette, theme] of [['a11y-deuteranopia', 'a11y-deuteranopia'], ['indaco', 'indaco-dark']]) {
				document.documentElement.setAttribute('data-palette', palette);
				await render(true);
				expect(engine().mock.lastCall?.[2]).toBe(theme);
			}
			expect(themeFetch.mock.calls.map(([n]) => n)).toEqual(['onyx', 'a11y-base', 'a11y-deuteranopia', 'indaco', 'indaco-dark']);
		});

		it('is not asked for by a deck it cannot serve: another size, or a plugin with its own fonts', async () => {
			engine().mockImplementation(accepting);
			serveTail(true);
			for (const source of ['---\nsize: 4:3\n---\n\n# One\n', '# One\n\n$$x^2$$\n']) {
				const host = document.createElement('figure');
				document.body.appendChild(host);
				const renderer = createSingleSlideRenderer(opts);
				renderer.prefetchTheme('indaco', 'light', true, source);
				await renderer.renderInto(host, source, false, 'indaco', undefined, undefined, undefined, { slideIndex: 0, slideCount: 1, slideMarkdown: source, focused: true });
			}
			expect(sheetFetch).not.toHaveBeenCalled();
			expect(themeFetch.mock.calls.map(([n]) => n)).toEqual(expect.arrayContaining(['feybon', 'indaco']));
		});

		it('is not asked for a palette nobody ships', async () => {
			for (const palette of ['my-saved-theme', 'constructor', 'indaco-dark']) {
				document.documentElement.setAttribute('data-palette', palette);
				engine().mockImplementation(accepting);
				await render(true);
			}
			expect(sheetFetch).not.toHaveBeenCalled();
			expect(ensure).toHaveBeenCalledTimes(3);
		});
	});
});
