import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SRC_PREFIX } from './studio-store';

const prefetchLive = vi.fn();
const createThemeFetcher = vi.fn((_themeBase: string, _opts?: { live?: boolean }) => ({ prefetchLive }));
vi.mock('@/lib/load-engine', () => ({ ensureEngine: () => Promise.resolve() }));
vi.mock('@/lib/theme-fetch', () => ({ createThemeFetcher }));

const seed = (json: string) => {
	document.body.innerHTML = `<script type="application/json" data-studio-boot>${json}</script>`;
};
const PLAIN = '---\npalette: cuoio\n---\n\n# One\n\n- a\n';

describe('studio-boot-theme', () => {
	beforeEach(() => {
		vi.resetModules();
		prefetchLive.mockClear();
		createThemeFetcher.mockClear();
		localStorage.clear();
		sessionStorage.clear();
		seed('{"engineUrl":"/p/esm/engine.js","themeBase":"/p/palettes/"}');
	});
	afterEach(() => {
		delete document.documentElement.dataset.palette;
		delete document.documentElement.dataset.mode;
		document.body.innerHTML = '';
		localStorage.clear();
	});

	it('a first visit warms the pane base: the welcome deck holds a pane slide', async () => {
		await import('./studio-boot-theme');
		expect(createThemeFetcher).toHaveBeenCalledWith('/p/palettes/', { live: true });
		expect(prefetchLive.mock.calls).toEqual([['cuoio', 'light', true, undefined]]);
	});

	it('hands over the pane base the head seed started beside the newcomer bake', async () => {
		const seeded = Promise.resolve('css');
		window.__studioPackedBase = seeded;
		await import('./studio-boot-theme');
		expect(window.__studioPackedBase, 'the page keeps no second hold on the text').toBeUndefined();
		expect(prefetchLive.mock.calls).toEqual([['cuoio', 'light', true, seeded]]);
	});

	it('a deck with no panes warms the plain base, in the page’s own palette and mode', async () => {
		localStorage.setItem(`${SRC_PREFIX}welcome`, JSON.stringify(PLAIN));
		document.documentElement.dataset.palette = 'indaco';
		document.documentElement.dataset.mode = 'dark';
		await import('./studio-boot-theme');
		expect(prefetchLive.mock.calls).toEqual([['indaco', 'dark', false, undefined]]);
	});

	it.each(['[null]', '"abc"', '{"length":1}'])('saved data it cannot read (%s) does not stop the island', async (index) => {
		localStorage.setItem('feybon-studio-deck-index', index);
		await expect(import('./studio-boot-theme')).resolves.toBeDefined();
	});

	it('fetches nothing when the page names no theme base, or one that is not a plain path', async () => {
		seed('{"themeBase":"//elsewhere.test/palettes/"}');
		await import('./studio-boot-theme');
		expect(createThemeFetcher).not.toHaveBeenCalled();
	});
});
