// Which sheet a full-deck render composes: a surface that stays in this tab (`'live'`, the scoped sheet) takes the
// preview's packed one, and everything an export or the Reading view builds keeps the full one, byte for byte.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchers: { live?: boolean }[] = [];
const bases: string[] = [];
const sheets: (string | undefined)[] = [];
let html = '<section data-feybon-slide="1" id="1"><h1>One</h1></section>';

async function load() {
	(window as unknown as { FeybonPlayground: unknown }).FeybonPlayground = { addThemes: () => {}, hasTheme: () => true };
	vi.resetModules();
	vi.doMock('@/lib/theme-fetch', () => ({
		createThemeFetcher: (_base: string, o: { live?: boolean } = {}) => {
			fetchers.push(o);
			const note = (what: string) => async (...a: unknown[]) => void bases.push(`${what}:${a[a.length - 1] === true ? 'panes' : 'plain'}`);
			return { ensure: note('ensure'), ensureBase: note('base'), ensurePluginFaces: note('faces') };
		},
	}));
	vi.doMock('@/lib/load-engine', () => ({ ensureEngine: async () => {} }));
	vi.doMock('@/lib/render-engine', () => ({
		renderMarkdown: async (_pg: unknown, _src: string, _theme: string, o?: { liveSheet?: string }) => {
			sheets.push(o?.liveSheet);
			return { html, css: '.engine{}' };
		},
	}));
	vi.doMock('@/playground/font-embed.js', () => ({ previewFontFaceCss: () => '' }));
	return import('./deck-render');
}

const options = { themeBase: '/palettes/', engineUrl: '/e.js', runtimeUrl: '/r.js' } as never;
const PANES = '# One\n\n<!-- @panes{2} -->\n\n::: pane\n\nA\n\n:::\n';

beforeEach(() => {
	fetchers.length = bases.length = sheets.length = 0;
	html = '<section data-feybon-slide="1" id="1"><h1>One</h1></section>';
});

describe('buildDeckRender picks its sheet by where the render goes', () => {
	it('a live surface composes from the packed base', async () => {
		const { buildDeckRender } = await load();
		await buildDeckRender(options, '# One\n', 'indaco', 'light', undefined, undefined, 'scoped', 'live');
		expect(fetchers).toEqual([{ live: true }]);
		expect(bases).toEqual(['ensure:plain']);
		expect(sheets).toEqual(['plain']);
	});

	it('a saved theme and a math deck on a live surface ask for the packed base too', async () => {
		const { buildDeckRender } = await load();
		await buildDeckRender(options, '# One\n\n$$x^2$$\n', 'mine', 'light', { name: 'mine', css: '' }, undefined, 'scoped', 'live');
		expect(fetchers).toEqual([{ live: true }]);
		expect(bases).toEqual(['faces:plain', 'base:plain']);
		expect(sheets).toEqual(['plain']);
	});

	it('a drawn pane the source reader missed is drawn again under the pane sheet', async () => {
		html = '<section data-feybon-slide="1" id="1"><fey-pane></fey-pane></section>';
		const { buildDeckRender } = await load();
		await buildDeckRender(options, '# One\n', 'indaco', 'light', undefined, undefined, 'scoped', 'live');
		expect(bases).toEqual(['ensure:plain', 'base:panes']);
		expect(sheets).toEqual(['plain', 'panes']);
	});

	it.each([
		['an export', 'scoped', 'inline'],
		['a print or player export with the flat pack', 'flat', 'inline'],
		['the Reading view', 'flat', 'live'],
	] as const)('%s keeps the full sheet', async (_name, styles, photos) => {
		const { buildDeckRender } = await load();
		await buildDeckRender(options, PANES, 'indaco', 'light', undefined, undefined, styles, photos);
		expect(fetchers).toEqual([{ live: false }]);
		expect(bases).toEqual(['ensure:plain']);
		expect(sheets).toEqual([undefined]);
	});
});
