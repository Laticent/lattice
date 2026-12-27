// A slide that needs a part of the preview runtime the live frame lacks waits for it with the old slide up
// (lib/runtime/parts/table.mjs). A newer change must end that wait: held, a click on the next slide did nothing until the
// part landed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/render-engine', () => ({ renderMarkdown: vi.fn(async (_pg: unknown, md: string) => ({ html: `<article class="feybon"><section class="${md.includes('photos') ? 'collage' : 'content'}">${md}</section></article>`, css: '' })) }));
vi.mock('../lib/preview-sheet', () => ({ preparePreviewCss: async () => undefined, previewRenderer: async () => undefined }));
vi.mock('../lib/theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, ensureBase: async () => {}, ensurePluginFaces: async () => {}, pluginFacesActive: () => '', fetch: async () => {} }),
}));
vi.mock('./font-embed.js', () => ({ previewFontFaceCss: () => '' }));

import { clearDeckMemo, clearSliceCache, createSingleSlideRenderer, type StaleHost } from './single-slide-render';

beforeEach(() => {
	vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { hasTheme: () => false, addThemes: () => {} };
	clearDeckMemo();
	clearSliceCache();
});
afterEach(() => {
	(window as unknown as { FeybonPlayground?: unknown }).FeybonPlayground = undefined;
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

/** A renderer whose frame shows a plain slide, and whose runtime says every collage slide waits for `land`. */
async function shown() {
	const r = createSingleSlideRenderer({ themeBase: 'https://x/palettes/', runtimeUrl: 'https://x/rt.js' });
	const host = document.createElement('figure') as StaleHost;
	document.body.appendChild(host);
	await r.renderInto(host, '# plain', false);
	const fr = host.querySelector('iframe.live') as HTMLIFrameElement;
	const doc = document.implementation.createHTMLDocument('');
	doc.documentElement.setAttribute('data-feybon-write', '1');
	doc.body.innerHTML = '<article class="feybon"><section># plain</section></article>';
	let land: () => void = () => {};
	const asked = vi.fn();
	const win = {
		__feybonPartsFor: (names: string[]) => {
			if (!names.length) return null;
			asked(names);
			return new Promise<void>((res) => (land = res));
		},
	};
	Object.defineProperty(fr, 'contentDocument', { configurable: true, get: () => doc });
	Object.defineProperty(fr, 'contentWindow', { configurable: true, get: () => win });
	(fr.onload as (() => void) | null)?.();
	return { r, host, asked, land: () => land(), text: () => doc.querySelector('.feybon')?.textContent ?? '', html: () => `${fr.srcdoc}` };
}

describe('a slide that waits for a runtime part', () => {
	it('keeps the slide before it up until the part lands', async () => {
		const { r, host, asked, land, text, html } = await shown();
		const before = html();
		const out = r.renderInto(host, '# photos', false);
		await vi.waitFor(() => expect(asked).toHaveBeenCalledWith(['tiles']));
		expect(text()).toBe('# plain');
		expect(html()).toBe(before);
		land();
		expect((await out).ok).toBe(true);
		expect(text() + html()).toContain('# photos');
		r.dispose();
	});

	it('stands down the moment a newer change arrives, without drawing', async () => {
		const { r, host, asked, text, html } = await shown();
		const before = html();
		const stale = new AbortController();
		host.__feybonStale = stale.signal;
		const out = r.renderInto(host, '# photos', false);
		await vi.waitFor(() => expect(asked).toHaveBeenCalled());
		stale.abort();
		expect(await out).toMatchObject({ ok: false, error: 'renderer disposed' });
		expect(text()).toBe('# plain');
		expect(html()).toBe(before);
		r.dispose();
	});

	it('never starts to wait when the newer change arrived while it was still in the engine', async () => {
		const { r, host, text } = await shown();
		const stale = new AbortController();
		host.__feybonStale = stale.signal;
		const out = r.renderInto(host, '# photos', false);
		stale.abort();
		expect(await out).toMatchObject({ ok: false, error: 'renderer disposed' });
		expect(text()).toBe('# plain');
		r.dispose();
	});

	it('keeps its own signal when a newer render has already put its own on the host', async () => {
		const { r, host, asked, text } = await shown();
		const stale = new AbortController();
		host.__feybonStale = stale.signal;
		const out = r.renderInto(host, '# photos', false);
		host.__feybonStale = new AbortController().signal;
		await vi.waitFor(() => expect(asked).toHaveBeenCalled());
		stale.abort();
		expect(await out).toMatchObject({ ok: false, error: 'renderer disposed' });
		expect(text()).toBe('# plain');
		r.dispose();
	});

	it('still draws a slide that needs no part, whatever arrived meanwhile', async () => {
		const { r, host, text, html } = await shown();
		const stale = new AbortController();
		host.__feybonStale = stale.signal;
		const out = r.renderInto(host, '# typing', false);
		stale.abort();
		expect((await out).ok).toBe(true);
		expect(text() + html()).toContain('# typing');
		r.dispose();
	});
});
