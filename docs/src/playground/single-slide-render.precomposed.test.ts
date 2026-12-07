/**
 * THE PRECOMPOSED PREVIEW SHEET, host side (#3644). The focused preview of a default deck asks the
 * engine to render with the build-composed sheet instead of fetching and registering lattice.css and
 * the palette. The engine decides (test/unit/engine/precomposed-preview.test.js); what is tested here
 * is that the host takes the sheet only when the engine used it, and otherwise renders the normal way.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ensure = vi.fn(async () => {});
vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn() }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure, ensureBase: async () => {}, ensureKatexFaces: async () => {}, katexFacesActive: () => false, fetch: async () => {} }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));
// The newcomer's upgrade waits for the first slide and a pause; here a test fires it by hand.
const pauses: (() => void)[] = [];
vi.mock('../components/studio/first-slide', () => ({
	afterFirstSlideAndPause: (fn: () => void) => {
		pauses.push(fn);
		return () => {};
	},
}));
// A pass-through spy: the real renderer, counted, so a test can say how many times a host built one.
vi.mock('../lib/preview-sheet', async (importOriginal) => {
	const real = await importOriginal<typeof import('../lib/preview-sheet')>();
	return { ...real, previewRenderer: vi.fn(real.previewRenderer) };
});

import { __resetPreviewSheets, newcomerSourceKey, PREVIEW_SHEET_UPGRADE, prepareNewcomerCss, previewRenderer } from '../lib/preview-sheet';
import { renderMarkdown } from '../lib/render-engine';
import { NEWCOMER_PREVIEW_FILE, PREPARED_PREVIEW_FILE, prepareThemeFontUrls } from '../lib/theme-font-urls.mjs';
import { clearDeckMemo, clearSanitizeMemo, clearSliceCache, createSingleSlideRenderer } from './single-slide-render';

const opts = { themeBase: 'https://x/themes/', runtimeUrl: 'https://x/rt.js' };
const engine = () => renderMarkdown as unknown as ReturnType<typeof vi.fn>;
const DECK = '# Quarterly review\n\nRevenue grew.\n';
const TEMPLATE = prepareThemeFontUrls('@font-face{src:url(fonts/body.woff2)}');
const SHEET_CSS = '@font-face{src:url(https://x/themes/fonts/body.woff2)}';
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
	(window as unknown as { LatticePlayground: unknown }).LatticePlayground = { hasTheme: () => false, addThemes: () => {} };
	document.documentElement.setAttribute('data-palette', 'cuoio');
	document.documentElement.setAttribute('data-mode', 'light');
	__resetPreviewSheets();
	sheetFetch.mockClear();
	(previewRenderer as unknown as ReturnType<typeof vi.fn>).mockClear();
	vi.stubGlobal('fetch', sheetFetch);
	ensure.mockClear();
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
	html: '<article class="lattice"><section id="1"><h1>Quarterly review</h1></section></article>',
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
		await render(true, '.lattice img[data-asset="bench-0"]{object-position:50% 50%}');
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
		(window as unknown as { LatticePlayground: unknown }).LatticePlayground = { hasTheme: (n: string) => n === 'lattice', addThemes: () => {} };
		engine().mockImplementation(accepting);
		await render(true);
		expect(sheetRequests()).toBe(0);
		expect(engine().mock.calls[0][3]).not.toHaveProperty('preparedPreviewCss');
	});

	it('is never asked for by a preview that is not the focused one, or for dark mode', async () => {
		engine().mockImplementation(accepting);
		await render(false);
		document.documentElement.setAttribute('data-mode', 'dark');
		await render(true);
		expect(sheetRequests()).toBe(0);
	});
});

describe("the newcomer's cut of the sheet", () => {
	const CUT_TEMPLATE = `/*lattice-newcomer:${newcomerSourceKey(DECK)}*/\n${prepareThemeFontUrls('@font-face{src:url(fonts/body.woff2)}.cut{}')}`;
	const serveBoth = () =>
		sheetFetch.mockImplementation(async (url: string) => {
			if (url === opts.themeBase + PREPARED_PREVIEW_FILE) return new Response(TEMPLATE);
			if (url === opts.themeBase + NEWCOMER_PREVIEW_FILE) return new Response(CUT_TEMPLATE);
			return new Response('', { status: 404 });
		});
	const flush = () => new Promise((r) => setTimeout(r, 0));

	it('never serves a render made under the cut once the whole sheet has replaced it', async () => {
		serveBoth();
		pauses.length = 0;
		engine().mockImplementation(accepting);
		await prepareNewcomerCss(opts.themeBase);
		const host = document.createElement('figure');
		document.body.appendChild(host);
		const renderer = createSingleSlideRenderer(opts);
		const go = () => renderer.renderInto(host, DECK, false, undefined, undefined, undefined, undefined, { slideIndex: 0, slideCount: 1, slideMarkdown: DECK, focused: true });
		await go();
		expect(engine().mock.calls[0][3]?.preparedPreviewCss?.css).toContain('.cut');
		await flush();
		expect(pauses).toHaveLength(1);
		const heard = vi.fn();
		window.addEventListener(PREVIEW_SHEET_UPGRADE, heard);
		pauses[0]();
		await flush();
		await flush();
		expect(heard).toHaveBeenCalledTimes(1);
		window.removeEventListener(PREVIEW_SHEET_UPGRADE, heard);
		// The same source again: a cache keyed without the sheet would hand back the cut render and never call the engine.
		await go();
		expect(engine()).toHaveBeenCalledTimes(2);
		expect(engine().mock.calls[1][3]).toMatchObject({ preparedPreviewCss: { css: SHEET_CSS } });
	});
});
