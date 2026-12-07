/**
 * THE NEWCOMER'S CUT (preview-sheet.ts). A first visit renders the welcome slide from a build-time cut of the
 * prepared sheet; any other source uses the whole sheet; once the first slide is shown and the user has paused,
 * the whole sheet loads and `lattice:preview-sheet-upgrade` tells the previews to render again under it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The first slide is shown and the user has paused as soon as anyone asks: the upgrade runs at once.
let pauseHandlers: (() => void)[] = [];
vi.mock('../components/studio/first-slide', () => ({
	afterFirstSlideAndPause: (fn: () => void) => {
		pauseHandlers.push(fn);
		return () => {};
	},
}));

import { __resetPreviewSheets, newcomerSourceKey, PREVIEW_SHEET_UPGRADE, prepareNewcomerCss, previewRenderer, warmPreparedCss } from './preview-sheet';
import { NEWCOMER_PREVIEW_FILE, PREPARED_PREVIEW_FILE, prepareThemeFontUrls } from './theme-font-urls.mjs';

const BASE = 'https://x/themes/';
const WELCOME = '# Markdown for the boardroom\n';
// Real sheets carry prepared font URLs (the cut keeps every @font-face), which the page puts back against themeBase.
const FACE = '@font-face{src:url(fonts/body.woff2)}';
const WHOLE_TEMPLATE = prepareThemeFontUrls(`${FACE}.whole{color:red}`);
const CUT_TEMPLATE = `/*lattice-newcomer:${newcomerSourceKey(WELCOME)}*/\n${prepareThemeFontUrls(`${FACE}.cut{color:red}`)}`;
const WHOLE = '@font-face{src:url(https://x/themes/fonts/body.woff2)}.whole{color:red}';
const net = vi.fn(async (url: string) => {
	if (url === BASE + PREPARED_PREVIEW_FILE) return new Response(WHOLE_TEMPLATE);
	if (url === BASE + NEWCOMER_PREVIEW_FILE) return new Response(CUT_TEMPLATE);
	return new Response('', { status: 404 });
});
const requests = (file: string) => net.mock.calls.filter(([u]) => u === BASE + file).length;
// The engine stand-in: it uses whatever prepared sheet it is handed, as lib/engine/index.js does for a default deck.
const engine = vi.fn(async (_source: string, o: { preparedPreviewCss?: { css: string } } | undefined) => ({ html: '<section></section>', css: o?.preparedPreviewCss?.css ?? 'composed' }));
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
	__resetPreviewSheets();
	pauseHandlers = [];
	net.mockClear();
	engine.mockClear();
	vi.stubGlobal('fetch', net);
});

describe('the newcomer cut', () => {
	it('renders the welcome source from the cut, tagged, and fetches no whole sheet', async () => {
		await prepareNewcomerCss(BASE);
		const render = await previewRenderer(BASE, engine, async () => {});
		expect(render?.tagFor(WELCOME)).toBe('N');
		const out = await render?.(WELCOME, undefined);
		expect(out?.css).toContain('.cut');
		expect(out?.sheetTag).toBe('N');
		expect(requests(PREPARED_PREVIEW_FILE)).toBe(0);
	});

	it('renders any other source from the whole sheet, untagged', async () => {
		await prepareNewcomerCss(BASE);
		const render = await previewRenderer(BASE, engine, async () => {});
		const edited = `${WELCOME}more\n`;
		expect(render?.tagFor(edited)).toBe('');
		const out = await render?.(edited, undefined);
		expect(out?.css).toBe(WHOLE);
		expect(out?.sheetTag).toBe('');
	});

	it('upgrades to the whole sheet after the pause and tells the previews', async () => {
		await prepareNewcomerCss(BASE);
		const render = await previewRenderer(BASE, engine, async () => {});
		const heard = vi.fn();
		window.addEventListener(PREVIEW_SHEET_UPGRADE, heard);
		await render?.(WELCOME, undefined);
		await flush();
		expect(pauseHandlers).toHaveLength(1);
		pauseHandlers[0]();
		await flush();
		await flush();
		expect(heard).toHaveBeenCalledTimes(1);
		expect(render?.tagFor(WELCOME)).toBe('');
		expect((await render?.(WELCOME, undefined))?.css).toBe(WHOLE);
		window.removeEventListener(PREVIEW_SHEET_UPGRADE, heard);
	});

	it('never schedules the upgrade for a bake', async () => {
		await prepareNewcomerCss(BASE, { upgrade: false });
		const render = await previewRenderer(BASE, engine, async () => {});
		await render?.(WELCOME, undefined);
		await flush();
		expect(pauseHandlers).toHaveLength(0);
	});

	it('warms the cut, not the whole sheet, while the cut is in use', async () => {
		await prepareNewcomerCss(BASE);
		warmPreparedCss(BASE);
		await flush();
		expect(requests(PREPARED_PREVIEW_FILE)).toBe(0);
	});

	it('leaves a returning visit as it was: no cut requested, the whole sheet, untagged', async () => {
		const render = await previewRenderer(BASE, engine, async () => {});
		expect(requests(NEWCOMER_PREVIEW_FILE)).toBe(0);
		expect(render?.tagFor(WELCOME)).toBe('');
		expect((await render?.(WELCOME, undefined))?.css).toBe(WHOLE);
	});

	it('ignores a cut that names no source', async () => {
		net.mockImplementationOnce(async () => new Response(prepareThemeFontUrls(`${FACE}.cut{color:red}`)));
		expect(await prepareNewcomerCss(BASE)).toBeUndefined();
	});
});
