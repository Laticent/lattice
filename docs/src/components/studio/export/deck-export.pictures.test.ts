// What the Studio's exporters ask of the picture loop and of the camera: how many pictures printing holds, and when the camera's
// parsed stylesheet is let go. The camera is stood in, and refuses every slide: what is asked of it comes before its answer.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const camera = vi.hoisted(() => ({ forgetRules: vi.fn() }));
vi.mock('../../../../../lib/core/slide-camera.mjs', async (real) => ({
	...(await real<Record<string, unknown>>()),
	forgetRules: camera.forgetRules,
	captureSlideCanvases: async () => {
		throw new Error('no camera here');
	},
}));
vi.mock('../../../playground/font-embed.js', async (real) => ({
	...(await real<Record<string, unknown>>()),
	buildFontEmbedCss: async () => '',
	buildFamilyFontCss: async () => '',
	ensureFontsLoaded: async () => {},
}));
const loop = vi.hoisted(() => ({ held: [] as number[] }));
vi.mock('./photograph-ahead.js', async (real) => {
	const mod = await real<typeof import('./photograph-ahead.js')>();
	return {
		...mod,
		photographAhead: (total: number, opts: Parameters<typeof mod.photographAhead>[1]) => {
			loop.held.push(opts.held);
			return mod.photographAhead(total, opts);
		},
	};
});

import { bakeDeckSections, rasterizeDeckImages } from './deck-export.js';
import { picturesHeld } from './photograph-ahead.js';

const render = () => ({ html: '', css: '', mode: 'light', geom: { w: 1280, h: 720 }, runtimeUrl: '', fontCss: '' });

beforeEach(() => {
	// jsdom parses no `srcdoc`, so the export's frame is handed a document with one slide (as in deck-export.test.ts).
	const inner = document.implementation.createHTMLDocument('capture');
	inner.body.innerHTML = '<div class="feybon"><section><h1>One</h1></section></div>';
	const create = document.createElement.bind(document);
	vi.spyOn(document, 'createElement').mockImplementation(((tag: string, opts?: ElementCreationOptions) => {
		const el = create(tag, opts);
		if (tag.toLowerCase() !== 'iframe') return el;
		Object.defineProperty(el, 'contentDocument', { get: () => inner });
		Object.defineProperty(el, 'contentWindow', { get: () => null });
		Object.defineProperty(el, 'srcdoc', { get: () => '', set: () => void el.dispatchEvent(new Event('load')) });
		return el;
	}) as typeof document.createElement);
	loop.held.length = 0;
	camera.forgetRules.mockClear();
});
afterEach(() => vi.restoreAllMocks());

it('printing holds three pictures, also where other exports hold one, and lets the stylesheet go when it ends', async () => {
	expect(picturesHeld(), 'this browser does not report its memory').toBe(1);
	await expect(rasterizeDeckImages(render())).rejects.toThrow('no camera here');
	expect(loop.held).toEqual([3]);
	expect(camera.forgetRules).toHaveBeenCalledTimes(1);
});

it('a frame that photographs nothing keeps the stylesheet for the slide map’s next poster', async () => {
	await bakeDeckSections(render());
	expect(camera.forgetRules).not.toHaveBeenCalled();
});
