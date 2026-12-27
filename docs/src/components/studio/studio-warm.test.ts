import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_FRAME_FILE } from '../../../../lib/export/capture-frame-shell.mjs';
import { PLAYER_FRAME_FILE } from '../../../../lib/export/player-frame-shell.mjs';
import { STUDIO_ASSETS } from '../../../../lib/plugins/assets.generated.mjs';
import { recordEngineUrl, resetEngineBase } from '../../lib/engine-base';
import { PREPARED_THEME_FILE } from '../../lib/theme-font-urls.mjs';
import { lazyPanel, type Warmable, warmPanels } from './lazy-panel';
import { startStudioWarmUp, WARM_FONT_FILES, warmable } from './studio-warm';

// The chart loader the warm-up reaches through a dynamic import, as spies (vitest hoists both above the imports).
const charts = vi.hoisted(() => ({ ensureCharts: vi.fn(async (_kinds: readonly string[]) => {}), ensureCalloutLayer: vi.fn(async (_needed: boolean) => {}), ensurePositional: vi.fn(async (_needed: boolean) => {}) }));
vi.mock('../../lib/ensure-charts', () => charts);

// The queue's branches, without fetching anything: a fake `warmPanels` records the queue it is
// handed. What each surface actually loads, and that it opens offline, is
// docs/e2e/studio-warm-offline.spec.ts on the built site.

function queueFor(inputs: { source?: string; diagramRuntimeUrl?: string | null; foundryUsed?: boolean; themeBase?: string | null; firstSlide?: Promise<unknown>; lite?: boolean }): ReadonlyArray<Warmable> {
	let queue: ReadonlyArray<Warmable> = [];
	startStudioWarmUp({
		warmPanels: (q) => {
			queue = q;
			return () => {};
		},
		source: inputs.source ?? '',
		diagramRuntimeUrl: inputs.diagramRuntimeUrl ?? null,
		foundryUsed: inputs.foundryUsed ?? false,
		themeBase: inputs.themeBase ?? null,
		lite: () => inputs.lite ?? false,
		...(inputs.firstSlide ? { firstSlide: inputs.firstSlide } : {}),
	});
	return queue;
}

afterEach(() => {
	resetEngineBase();
	Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true });
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('startStudioWarmUp', () => {
	it('warms the clip notice, Hide/Show, Compose, Present, the reading view and the deck’s chart kernels; not Foundry for a browser that never opened it', () => {
		expect(queueFor({})).toHaveLength(6);
	});

	it('adds Foundry once this browser has opened it', () => {
		expect(queueFor({ foundryUsed: true })).toHaveLength(7);
	});

	it('adds the browser library of a plugin the deck uses outside code, and fetches it without running it', async () => {
		const fetch = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetch);
		recordEngineUrl('/playground/v/abc/feybon-playground.js');
		const queue = queueFor({ source: 'Euler: $e^{i\\pi}+1=0$' });
		expect(queue).toHaveLength(7);
		await queue[6].load();
		// The library's script, read from the plugin table, beside the engine.
		const script = STUDIO_ASSETS.find((a) => a.script)?.script;
		expect(fetch).toHaveBeenCalledWith(`/playground/v/abc/${script}`);
		// A deck that only quotes the syntax in code warms nothing for it.
		expect(queueFor({ source: 'Write `$x$` for math.' })).toHaveLength(6);
	});

	it('adds the diagram library — the Mermaid plugin\'s payload, beside the runtime — and fetches it without running it', async () => {
		// The SAME file the preview frames' runtime loads (lib/plugins/host-browser.mjs
		// `ensureLibrary`), so the warm-up fills the cache the first diagram reads from.
		const fetch = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetch);
		const queue = queueFor({ diagramRuntimeUrl: '/playground/v/abc/feybon-runtime.js' });
		expect(queue).toHaveLength(7);
		await queue[6].load();
		expect(fetch).toHaveBeenCalledWith('/playground/v/abc/mermaid.min.js');
	});

	it('loads the chart kernels and the callout layer the deck on screen names, after the first slide, through the render\'s loader', async () => {
		// The preview renders only the slide on screen, so a chart further on is never fetched online, and offline the reading
		// view (the whole deck, rendered in this page) had no kernel for it (nightly 48636639299, the Welcome deck's bar chart).
		const source = '# Deck\n\n---\n\n<!-- @meta{bar} -->\n\n## Sales\n\n- North `4`\n- South `3`\n';
		const chartsNeeded = vi.fn(() => ['bar']);
		const calloutsNeeded = vi.fn(() => true);
		vi.stubGlobal('FeybonPlayground', { chartsNeeded, calloutsNeeded });
		charts.ensureCharts.mockClear();
		charts.ensureCalloutLayer.mockClear();
		charts.ensurePositional.mockClear();
		let show: () => void = () => {};
		const firstSlide = new Promise<void>((r) => {
			show = r;
		});
		const queue = queueFor({ source, firstSlide });
		const loading = queue[5].load();
		for (let i = 0; i < 10; i++) await Promise.resolve();
		expect(charts.ensureCharts).not.toHaveBeenCalled();
		show();
		await loading;
		expect(chartsNeeded).toHaveBeenCalledWith(source);
		expect(charts.ensureCharts).toHaveBeenCalledWith(['bar']);
		expect(charts.ensureCalloutLayer).toHaveBeenCalledWith(true);
		// The deck has no CSS of its own, so the positional rewrite is not needed (lib/core/positional-gate.js).
		expect(charts.ensurePositional).toHaveBeenCalledWith(false);
	});

	it('under Save-Data keeps only the 1.7KB clip notice and Hide/Show\'s few hundred bytes, plus Foundry for a browser that asked for it', () => {
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		expect(queueFor({ source: '$x$', diagramRuntimeUrl: '/feybon-runtime.js' })).toHaveLength(2);
		expect(queueFor({ foundryUsed: true })).toHaveLength(3);
	});

	it('on a LITE device keeps only the clip notice, Hide/Show, the export shells and the runtime parts: no surfaces, no Foundry, no fonts (device-capability-tiers §4)', () => {
		expect(queueFor({ lite: true, source: '$x$', diagramRuntimeUrl: '/feybon-runtime.js', foundryUsed: true, themeBase: '/palettes/' })).toHaveLength(4);
		expect(queueFor({ lite: false, foundryUsed: true, themeBase: '/palettes/' }).length).toBeGreaterThan(7);
	});
});

// #3076: the fonts the preview frame skipped at startup (#3074), warmed into the HTTP cache after everything else.
describe('startStudioWarmUp — fonts', () => {
	const fetchStub = () => {
		const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response('woff2'));
		vi.stubGlobal('fetch', fetch);
		return fetch;
	};

	it('lists every face the base sheet declares outside KaTeX: text, icons and the emoji slices', () => {
		expect(WARM_FONT_FILES).toContain('jetbrains-500');
		expect(WARM_FONT_FILES).toContain('caveat-400');
		expect(WARM_FONT_FILES).toContain('shantell-400');
		expect(WARM_FONT_FILES).toContain('feybon-icons-400');
		expect(WARM_FONT_FILES).toContain('noto-color-emoji-0');
		expect(WARM_FONT_FILES.some((f) => f.startsWith('KaTeX'))).toBe(false);
		// The type sets' faces load when a deck names a set, never on warm-up.
		expect(WARM_FONT_FILES.some((f) => /^(inter|newsreader|fraunces|barlow)/.test(f))).toBe(false);
		expect(new Set(WARM_FONT_FILES).size).toBe(WARM_FONT_FILES.length);
	});

	it('appends one step per font, after every other warm-up, fetching the frame\'s own URL at low priority', async () => {
		const fetch = fetchStub();
		const queue = queueFor({ themeBase: '/playground/v/f1/palettes/' });
		expect(queue).toHaveLength(9 + WARM_FONT_FILES.length);
		await queue[9].load();
		expect(fetch).toHaveBeenCalledTimes(1);
		expect(fetch.mock.calls[0][0]).toBe(`/playground/v/f1/palettes/fonts/${WARM_FONT_FILES[0]}.woff2`);
		expect(fetch.mock.calls[0][1]).toMatchObject({ priority: 'low' });
	});

	it('requests no font before the first slide is shown', async () => {
		const fetch = fetchStub();
		let show: () => void = () => {};
		const firstSlide = new Promise<void>((r) => {
			show = r;
		});
		const queue = queueFor({ themeBase: '/playground/v/f2/palettes/', firstSlide });
		const loading = Promise.all(queue.slice(9).map((w) => w.load()));
		// Drain the microtasks the loaders queued: none may reach fetch while the slide is still pending.
		for (let i = 0; i < 10; i++) await Promise.resolve();
		expect(fetch).not.toHaveBeenCalled();
		show();
		await loading;
		expect(fetch).toHaveBeenCalledTimes(WARM_FONT_FILES.length);
	});

	it('waits for a quiet moment before each font, after the first slide', async () => {
		const fetch = fetchStub();
		let quietNow: () => void = () => {};
		const quiet = vi.fn(
			() =>
				new Promise<void>((r) => {
					quietNow = r;
				}),
		);
		let queue: ReadonlyArray<Warmable> = [];
		startStudioWarmUp({
			warmPanels: (q) => {
				queue = q;
				return () => {};
			},
			source: '',
			diagramRuntimeUrl: null,
			foundryUsed: false,
			themeBase: '/playground/v/f4/palettes/',
			quiet,
			lite: () => false,
		});
		const loading = queue[9].load();
		for (let i = 0; i < 10; i++) await Promise.resolve();
		expect(quiet).toHaveBeenCalledTimes(1);
		expect(fetch).not.toHaveBeenCalled();
		quietNow();
		await loading;
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('warms the theme the reading view renders with, after the first slide: the prepared base sheet, the palette and Cuoio', async () => {
		// The default deck's preview never fetches these (#3645), so without this step the reading view has no theme offline.
		const fetch = fetchStub();
		document.documentElement.setAttribute('data-palette', 'onyx');
		try {
			let show: () => void = () => {};
			const firstSlide = new Promise<void>((r) => {
				show = r;
			});
			const queue = queueFor({ themeBase: '/playground/v/s1/palettes/', firstSlide });
			const loading = queue[8].load();
			for (let i = 0; i < 10; i++) await Promise.resolve();
			expect(fetch).not.toHaveBeenCalled();
			show();
			await loading;
			const urls = fetch.mock.calls.map(([u]) => u);
			expect(urls).toContain(`/playground/v/s1/palettes/${PREPARED_THEME_FILE}`);
			expect(urls).toContain('/playground/v/s1/palettes/onyx.css');
			// A deck whose own front matter names Cuoio previews from the precomposed sheet whatever the site palette.
			expect(urls).toContain('/playground/v/s1/palettes/cuoio.css');
		} finally {
			document.documentElement.removeAttribute('data-palette');
		}
	});

	it('queues the theme step after every other warm-up and before the fonts, since it waits for a quiet moment', async () => {
		const fetch = fetchStub();
		recordEngineUrl('/playground/v/s2/feybon-playground.js');
		const queue = queueFor({ themeBase: '/playground/v/s2/palettes/', source: '$x$', foundryUsed: true });
		// clip, hide, the shells, compose, present, read, the chart kernels, the plugin library, Foundry, then the theme, then one step per font.
		expect(queue).toHaveLength(11 + WARM_FONT_FILES.length);
		await queue[10].load();
		expect(fetch.mock.calls.map(([u]) => u)).toContain(`/playground/v/s2/palettes/${PREPARED_THEME_FILE}`);
	});

	it('warms no font under Save-Data', () => {
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		expect(queueFor({ themeBase: '/playground/v/f3/palettes/' })).toHaveLength(4);
	});

	it('warms no font without a themeBase', () => {
		expect(queueFor({ themeBase: null })).toHaveLength(6);
	});
});

describe('warmable', () => {
	it('loads once, and a failure neither rejects nor stops the warm-up', async () => {
		vi.useFakeTimers();
		const failing = vi.fn(() => Promise.reject(new Error('offline')));
		const after = vi.fn(async () => ({}));
		const w = warmable(failing);
		warmPanels([w, warmable(after), lazyPanel('A', async () => () => null)]);
		await vi.runAllTimersAsync();
		await expect(w.load()).resolves.toBeUndefined();
		expect(failing).toHaveBeenCalledTimes(1);
		expect(after).toHaveBeenCalledTimes(1);
	});

	it('warms the export shells beside the engine, even under Save-Data, so an offline export finds them cached', async () => {
		const fetch = vi.fn(async (_url: string | URL) => new Response('<!doctype html>'));
		vi.stubGlobal('fetch', fetch);
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		await queueFor({ themeBase: '/playground/v/sh1/palettes/' })[2].load();
		expect(fetch.mock.calls.map(([u]) => String(u))).toEqual([CAPTURE_FRAME_FILE, PLAYER_FRAME_FILE].map((f) => `${location.origin}/playground/v/sh1/${f}`));
	});

	it('warms the runtime parts a host sends ahead, even under Save-Data, so a first flowchart typed offline draws', async () => {
		const fetch = vi.fn(async (_url: string | URL) => new Response(''));
		vi.stubGlobal('fetch', fetch);
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		await queueFor({ themeBase: '/playground/v/sh2/palettes/' })[3].load();
		const files = ['feybon-part-graph.js', 'feybon-dagre.js', 'feybon-part-callouts.js', 'feybon-part-drawn.js', 'feybon-part-tiles.js', 'feybon-part-ink.js'];
		expect(fetch.mock.calls.map(([u]) => String(u))).toEqual(files.map((f) => `${location.origin}/playground/v/sh2/${f}`));
	});

	it('fetches no runtime part before the surfaces: on a slow link the Compose editor waited behind them', async () => {
		const fetch = vi.fn(async (_url: string | URL) => new Response(''));
		vi.stubGlobal('fetch', fetch);
		const bare = queueFor({}).length;
		const queue = queueFor({ themeBase: '/playground/v/sh3/palettes/' });
		// The export shells are the one step a theme base adds ahead of the surfaces.
		await queue[2].load();
		expect(fetch.mock.calls.filter(([u]) => String(u).includes('feybon-part-'))).toEqual([]);
		await queue[bare + 1].load();
		expect(fetch.mock.calls.filter(([u]) => String(u).includes('feybon-part-'))).toHaveLength(5);
	});
});
