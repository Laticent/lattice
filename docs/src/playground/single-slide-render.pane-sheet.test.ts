// Which sheet the preview asks the engine for (`liveSheet`): one per deck, chosen from the source before the render, and put
// right after it when the engine drew a pane the source did not announce. The engine is mocked: what it composes for each is
// test/unit/engine/packed-base.test.js.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadFramesOnWrite } from '@/test/frame-load';
import { stubResizeObserver } from '@/test/single-slide-harness';

const ensureBase = vi.fn(async (_panes?: boolean) => {});
const ensureWrittenBase = vi.fn(async () => {});
vi.mock('../lib/render-engine', async () => (await import('@/test/single-slide-harness')).renderEngineMock);
vi.mock('../lib/theme-fetch', async () => {
	const { themeFetchMock } = await import('@/test/single-slide-harness');
	return { createThemeFetcher: () => ({ ...themeFetchMock.createThemeFetcher(), ensureBase: (panes?: boolean) => ensureBase(panes), ensureWrittenBase }) };
});
vi.mock('./font-embed.js', async () => (await import('@/test/single-slide-harness')).fontEmbedMock);

import { renderMarkdown } from '../lib/render-engine';
import { clearDeckMemo, clearSliceCache, createSingleSlideRenderer } from './single-slide-render';

const mock = renderMarkdown as unknown as ReturnType<typeof vi.fn>;
let restoreFrames: () => void = () => {};
beforeEach(() => {
	restoreFrames = loadFramesOnWrite();
	// No object URLs: the sheet is then written into the document, where the test can read it.
	vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
		throw new Error('no object URLs');
	});
	stubResizeObserver();
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: () => false, addThemes: () => {} };
	mock.mockReset();
	ensureBase.mockClear();
	clearDeckMemo();
	clearSliceCache();
});
afterEach(() => {
	vi.restoreAllMocks();
	restoreFrames();
	(window as unknown as { FeybonPlayground?: unknown }).FeybonPlayground = undefined;
	document.body.innerHTML = '';
});

/** Render `md`, the engine answering `body`; the sheets it was asked for, in order. */
async function sheetsFor(md: string, body: string): Promise<unknown[]> {
	mock.mockImplementation(async (_pg: unknown, _md: string, _theme: string, o: { liveSheet?: string }) => ({ html: `<article class="feybon"><section>${body}</section></article>`, css: `/*${o.liveSheet}*/` }));
	const host = document.body.appendChild(document.createElement('figure'));
	const status = await createSingleSlideRenderer({ themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' }).renderInto(host, md, false);
	expect(status.ok).toBe(true);
	const sheets = mock.mock.calls.map((c) => c[3]?.liveSheet);
	expect(host.querySelector<HTMLIFrameElement>('iframe.live')?.srcdoc).toContain(`/*${sheets.at(-1)}*/`);
	return sheets;
}
const PANE = '<fey-pane class="list">x</fey-pane>';

it('a deck with no panes gets the plain sheet, in one render', async () => {
	expect(await sheetsFor('# One', 'x')).toEqual(['plain']);
	expect(ensureBase).not.toHaveBeenCalled();
});

it('a deck that may hold panes gets the pane sheet for a slide with none too', async () => {
	expect(await sheetsFor('# One\n\n<!-- @meta{pane=list} -->\n\n- a', 'x')).toEqual(['panes']);
});

it('a pane the source did not announce still gets the pane sheet', async () => {
	expect(await sheetsFor('# One\n\n<!-- @meta{PANE=list} -->\n\n- a', PANE)).toEqual(['plain', 'panes']);
	expect(ensureBase).toHaveBeenCalledWith(true);
});

it('a saved theme brings the base as written only when its CSS is broken', async () => {
	mock.mockResolvedValue({ html: '<article class="feybon"><section>x</section></article>', css: '' });
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: () => false, addThemes: () => {}, packsApart: (css: string) => css !== 'broken{' };
	const draw = (css: string) =>
		createSingleSlideRenderer({ themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' }).renderInto(document.body.appendChild(document.createElement('figure')), `# ${css}`, false, undefined, { name: 'mine', css });
	await draw('.a{b:c}');
	expect(ensureWrittenBase).not.toHaveBeenCalled();
	await draw('broken{');
	expect(ensureWrittenBase).toHaveBeenCalledTimes(1);
});
