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

import { __resetPreviewSheets } from '../lib/preview-sheet';
import { renderMarkdown } from '../lib/render-engine';
import { PREPARED_PREVIEW_FILE, prepareThemeFontUrls } from '../lib/theme-font-urls.mjs';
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
