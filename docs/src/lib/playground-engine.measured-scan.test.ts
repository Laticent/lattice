import { beforeEach, describe, expect, it, vi } from 'vitest';

// The style loader scans the slides the frame will hold. The measured split can hand back another form of a
// slide than the structural split the first scan read (a slide it keeps whole holds the classes the split's
// cover took away), so the bridge scans again and, when the base grew, renders again for the sheet. Found by
// the loader gate on social-grid.md (2026-12-01): the split-compare `.verdict` card-tag rule never loaded.

const render = vi.fn();
const growBase = vi.fn();
let version = 0;
vi.mock('./render-engine', () => ({ renderMarkdown: (...a: unknown[]) => render(...a) }));
vi.mock('./load-engine', () => ({ ensureEngine: async () => {} }));
vi.mock('./fit-pack-wanted', () => ({ mayWantMeasuredSplit: () => true }));
vi.mock('./sanitize-slide-html.js', () => ({ sanitizeSlideHtml: (h: string) => h }));
vi.mock('./measured-split', () => ({
	measuredSplitWanted: () => true,
	measuredSplitInFrame: async () => ({ html: MEASURED, memory: {} }),
}));
vi.mock('./theme-fetch', () => ({
	createThemeFetcher: () => ({ ensure: async () => {}, fetch: async () => {}, baseVersion: () => version, baseSignature: () => 's', growBase: (...a: unknown[]) => growBase(...a), backstop: async () => false }),
}));

import { createEngineBridge } from './playground-engine';

const SPLIT = '<article class="lattice"><section data-lattice-slide="1" class="split-cover"></section></article>';
const MEASURED = '<article class="lattice"><section data-lattice-slide="1" class="split-compare"><div class="verdict"></div></section></article>';

function setup() {
	const splitForPreview = vi.fn(() => ({ html: SPLIT, changed: 1, applies: true }));
	const renderDeck = vi.fn((a: { html: string; css: string }) => ({ count: 1, state: {}, patched: false, anchor: null, html: a.html }));
	(window as unknown as Record<string, unknown>).LatticePlayground = { hasTheme: () => true, splitForPreview };
	(window as unknown as Record<string, unknown>).LatticeDeckPreview = { renderDeck, measureDoc: () => document.createElement('iframe') };
	let n = 0;
	render.mockImplementation(async () => ({ html: '<article class="lattice"><section></section></article>', css: `sheet-${++n}`, width: 720, height: 1280 }));
	return { renderDeck };
}

describe('the bridge scans what the measured split mounts', () => {
	beforeEach(() => {
		render.mockReset();
		growBase.mockReset();
		version = 0;
	});

	it('scans the measured slides and renders again for the sheet when the base grew', async () => {
		const { renderDeck } = setup();
		// The structural split's cover needs nothing new; the measured slide's `.verdict` grows the base.
		growBase.mockImplementation(async (html: string) => {
			if (!html.includes('verdict')) return false;
			version++;
			return true;
		});
		const bridge = createEngineBridge('/palettes/', '/rt.js', undefined, []);
		const out = await bridge.renderInto(document.createElement('iframe'), '---\nfit: pack\n---\n# A\n', 'cuoio', 'light', { frameSig: '', lastSections: null }, true);
		expect(out.status).toBe('rendered');
		expect(growBase.mock.calls.map((c) => c[0])).toEqual([SPLIT, MEASURED]);
		expect(render).toHaveBeenCalledTimes(2);
		// The frame gets the measured slides under the sheet of the render after the base grew.
		expect(renderDeck).toHaveBeenCalledWith(expect.objectContaining({ html: MEASURED, css: 'sheet-2' }));
	});

	it("recomposes with the engine's restyle() at both scans, and never renders the deck again", async () => {
		const { renderDeck } = setup();
		// The engine's hook is non-enumerable, as lib/engine/index.js defines it: a spread drops it.
		let sheets = 0;
		const restyle = vi.fn(() => `restyled-${++sheets}`);
		render.mockImplementation(async () => Object.defineProperty({ html: '<article class="lattice"><section></section></article>', css: 'sheet-1', width: 720, height: 1280 }, 'restyle', { value: restyle, enumerable: false }));
		// Both scans grow the base: the structural split's, then the measured split's.
		growBase.mockImplementation(async () => {
			version++;
			return true;
		});
		const bridge = createEngineBridge('/palettes/', '/rt.js', undefined, []);
		await bridge.renderInto(document.createElement('iframe'), '---\nfit: pack\n---\n# A\n', 'cuoio', 'light', { frameSig: '', lastSections: null }, true);
		expect(render, 'a growth re-rendered the whole deck instead of recomposing the sheet').toHaveBeenCalledTimes(1);
		expect(restyle).toHaveBeenCalledTimes(2);
		expect(renderDeck).toHaveBeenCalledWith(expect.objectContaining({ html: MEASURED, css: 'restyled-2' }));
	});

	it('renders once when the measured slides need nothing new', async () => {
		const { renderDeck } = setup();
		growBase.mockResolvedValue(false);
		const bridge = createEngineBridge('/palettes/', '/rt.js', undefined, []);
		await bridge.renderInto(document.createElement('iframe'), '---\nfit: pack\n---\n# A\n', 'cuoio', 'light', { frameSig: '', lastSections: null }, true);
		expect(growBase).toHaveBeenCalledTimes(2);
		expect(render).toHaveBeenCalledTimes(1);
		expect(renderDeck).toHaveBeenCalledWith(expect.objectContaining({ html: MEASURED, css: 'sheet-1' }));
	});
});
