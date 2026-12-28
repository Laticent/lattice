// Which sheet the preview asks the engine for (`liveSheet`): one per deck, chosen from the source before the render, and put
// right after it when the engine drew a pane the source did not announce. The engine is mocked: what it composes for each is
// test/unit/engine/packed-base.test.js.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadFramesOnWrite } from '@/test/frame-load';
import { stubResizeObserver } from '@/test/single-slide-harness';

const ensureBase = vi.fn(async (_panes?: boolean) => {});
const ensureWrittenBase = vi.fn(async () => {});
const addPlainBase = vi.fn(async () => {});
vi.mock('../lib/render-engine', async () => (await import('@/test/single-slide-harness')).renderEngineMock);
vi.mock('../lib/theme-fetch', async () => {
	const { themeFetchMock } = await import('@/test/single-slide-harness');
	return { createThemeFetcher: () => ({ ...themeFetchMock.createThemeFetcher(), ensureBase: (panes?: boolean) => ensureBase(panes), ensureWrittenBase, addPlainBase }) };
});
vi.mock('./font-embed.js', async () => (await import('@/test/single-slide-harness')).fontEmbedMock);

import { __resetStandInsForTest } from '../lib/live-panes';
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
	addPlainBase.mockClear();
	__resetStandInsForTest();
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

it('a second palette drawn from the pane base brings the plain one, after the slide and when the page is idle', async () => {
	mock.mockImplementation(async (_pg: unknown, _md: string, _theme: string, o: { liveSheet?: string }) => ({ html: '<article class="feybon"><section>x</section></article>', css: `/*${o.liveSheet}*/` }));
	const held = new Set(['feybon:packed-panes']);
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: (n: string) => held.has(n), addThemes: () => {} };
	const idle: (() => void)[] = [];
	(window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback = (fn: () => void) => idle.push(fn);
	try {
		const renderer = createSingleSlideRenderer({ themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' });
		const host = document.body.appendChild(document.createElement('figure'));
		const sheet = async (palette: string, md: string) => {
			expect((await renderer.renderInto(host, md, false, palette)).ok).toBe(true);
			return mock.mock.calls.at(-1)?.[3]?.liveSheet;
		};
		// Decks with panes need the pane base in any palette, so they ask for nothing.
		for (const p of ['laguna', 'carta']) expect(await sheet(p, '# P\n\n<!-- @meta{pane=list} -->\n\n- a')).toBe('panes');
		expect(await sheet('cuoio', '# One')).toBe('panes');
		expect(idle).toHaveLength(0);
		expect(await sheet('indaco', '# Two')).toBe('panes');
		expect(idle).toHaveLength(1);
		expect(addPlainBase).not.toHaveBeenCalled();
		idle[0]();
		expect(addPlainBase).toHaveBeenCalledTimes(1);
		held.add('feybon:packed');
		expect(await sheet('indaco', '# Three')).toBe('panes');
		expect(await sheet('laguna', '# Four')).toBe('plain');
		expect(idle).toHaveLength(1);
	} finally {
		(window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback = undefined;
	}
});

it('an edited saved theme moves to the plain base, and one left alone keeps its sheet', async () => {
	mock.mockImplementation(async (_pg: unknown, _md: string, _theme: string, o: { liveSheet?: string }) => ({ html: '<article class="feybon"><section>x</section></article>', css: `/*${o.liveSheet}*/` }));
	const held = new Set(['feybon:packed-panes']);
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: (n: string) => held.has(n), addThemes: () => {} };
	const renderer = createSingleSlideRenderer({ themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' });
	const host = document.body.appendChild(document.createElement('figure'));
	const sheet = async (css: string, md: string) => {
		await renderer.renderInto(host, md, false, undefined, { name: 'mine', css });
		return mock.mock.calls.at(-1)?.[3]?.liveSheet;
	};
	expect(await sheet(':root{--a:1}', '# One')).toBe('panes');
	expect(await sheet(':root{--a:2}', '# Two')).toBe('panes');
	await vi.waitFor(() => expect(addPlainBase).toHaveBeenCalledTimes(1));
	held.add('feybon:packed');
	expect(await sheet(':root{--a:2}', '# Three')).toBe('panes');
	expect(await sheet(':root{--a:3}', '# Four')).toBe('plain');
});
