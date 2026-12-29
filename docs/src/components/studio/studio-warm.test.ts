import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_FRAME_FILE } from '../../../../lib/export/capture-frame-shell.mjs';
import { PLAYER_FRAME_FILE } from '../../../../lib/export/player-frame-shell.mjs';
import { STUDIO_ASSETS } from '../../../../lib/plugins/assets.generated.mjs';
import { recordEngineUrl, resetEngineBase } from '../../lib/engine-base';
import { PREPARED_THEME_FILE } from '../../lib/theme-font-urls.mjs';
import { lazyPanel, type Warmable, warmPanels } from './lazy-panel';
import { startStudioWarmUp, WARM_FONT_FILES, warmable, warmFilesOf } from './studio-warm';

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
	it('warms the clip notice, Hide/Show, Compose, Present, the reading view, the deck’s chart kernels, backup and restore; not Foundry for a browser that never opened it', () => {
		expect(queueFor({})).toHaveLength(8);
	});

	it('adds Foundry once this browser has opened it', () => {
		expect(queueFor({ foundryUsed: true })).toHaveLength(9);
	});

	it('adds the browser library of a plugin the deck uses outside code, and fetches it without running it', async () => {
		const fetch = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetch);
		recordEngineUrl('/playground/v/abc/feybon-playground.js');
		const queue = queueFor({ source: 'Euler: $e^{i\\pi}+1=0$' });
		expect(queue).toHaveLength(9);
		await queue[6].load();
		// The library's script, read from the plugin table, beside the engine.
		const script = STUDIO_ASSETS.find((a) => a.script)?.script;
		expect(fetch).toHaveBeenCalledWith(`/playground/v/abc/${script}`);
		// A deck that only quotes the syntax in code warms nothing for it.
		expect(queueFor({ source: 'Write `$x$` for math.' })).toHaveLength(8);
	});

	it('adds the diagram library — the Mermaid plugin\'s payload, beside the runtime — and fetches it without running it', async () => {
		// The SAME file the preview frames' runtime loads (lib/plugins/host-browser.mjs
		// `ensureLibrary`), so the warm-up fills the cache the first diagram reads from.
		const fetch = vi.fn(async () => new Response(''));
		vi.stubGlobal('fetch', fetch);
		const queue = queueFor({ diagramRuntimeUrl: '/playground/v/abc/feybon-runtime.js' });
		expect(queue).toHaveLength(9);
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

	it('fetches the backup files last, after the theme and every font', async () => {
		const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(''));
		vi.stubGlobal('fetch', fetch);
		const queue = queueFor({ source: '$x$', foundryUsed: true, themeBase: '/playground/v/last/palettes/' });
		await queue[queue.length - 3].load();
		expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining(`${WARM_FONT_FILES[WARM_FONT_FILES.length - 1]}.woff2`), expect.anything());
		await queue[queue.length - 2].load();
		expect(fetch.mock.calls.some(([url]) => url.includes('workspace-backup-warm'))).toBe(true);
		await queue[queue.length - 1].load();
		expect(fetch.mock.calls.some(([url]) => url.includes('workspace-restore-warm'))).toBe(true);
	});

	it('under Save-Data keeps only the clip notice, Hide/Show and backup, plus Foundry for a browser that asked for it', () => {
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		expect(queueFor({ source: '$x$', diagramRuntimeUrl: '/feybon-runtime.js' })).toHaveLength(3);
		expect(queueFor({ foundryUsed: true })).toHaveLength(4);
	});

	it('on a LITE device keeps only the clip notice, Hide/Show, the export shells and backup: no surfaces, no Foundry, no fonts (device-capability-tiers §4)', () => {
		expect(queueFor({ lite: true, source: '$x$', diagramRuntimeUrl: '/feybon-runtime.js', foundryUsed: true, themeBase: '/palettes/' })).toHaveLength(4);
		expect(queueFor({ lite: false, foundryUsed: true, themeBase: '/palettes/' }).length).toBeGreaterThan(9);
	});
});

// #4712: backup and restore are fetched, not imported, so a download that is cut off leaves nothing behind.
describe('warmFilesOf', () => {
	const here = 'https://feybon.test/_astro/workspace-backup-warm.abc123.js';
	const built = 'const d=["_astro/zip-read.D-_x1.js","_astro/dialog.B2.css"];import{t}from"./preload-helper.C3.js";t(()=>import(`./jszip.min.D4.js`),[0,1]);t(()=>import("./zip-read.D-_x1.js"))';
	const serve = (answer: (url: string) => Response | Promise<Response>) => {
		const fetch = vi.fn(async (url: string, _init?: RequestInit) => answer(url));
		vi.stubGlobal('fetch', fetch);
		return () => fetch.mock.calls.map(([url]) => url.replace('https://feybon.test/_astro/', ''));
	};
	const load = vi.fn(async () => {});
	afterEach(() => load.mockClear());

	it('fetches each file the built module names once, and runs none', async () => {
		const asked = serve((url) => new Response(url === here ? built : ''));
		await warmFilesOf({ here, load });
		expect(asked()).toEqual(['workspace-backup-warm.abc123.js', 'zip-read.D-_x1.js', 'dialog.B2.css', 'preload-helper.C3.js', 'jszip.min.D4.js']);
		expect(load).not.toHaveBeenCalled();
	});

	it('goes on when one file fails', async () => {
		const asked = serve((url) => (url.includes('zip-read') ? Promise.reject(new TypeError('cut')) : new Response(url === here ? built : '')));
		await expect(warmFilesOf({ here, load })).resolves.toBeDefined();
		expect(asked()).toHaveLength(5);
	});

	it('runs the imports on the dev server, whose module names no built file', async () => {
		serve(() => new Response('export const load = () => import("/src/components/studio/workspace-backup.ts")'));
		await warmFilesOf({ here, load });
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('imports nothing when its own file cannot be read', async () => {
		serve(() => new Response('gone', { status: 404 }));
		await expect(warmFilesOf({ here, load })).rejects.toThrow('404');
		expect(load).not.toHaveBeenCalled();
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

	it('appends one step per font, after the surfaces, fetching the frame\'s own URL at low priority', async () => {
		const fetch = fetchStub();
		const queue = queueFor({ themeBase: '/playground/v/f1/palettes/' });
		expect(queue).toHaveLength(10 + WARM_FONT_FILES.length);
		await queue[8].load();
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
		const loading = Promise.all(queue.slice(8, -2).map((w) => w.load()));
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
		const loading = queue[8].load();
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
			const loading = queue[7].load();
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

	it('queues the theme step after the surfaces and before the fonts, since it waits for a quiet moment', async () => {
		const fetch = fetchStub();
		recordEngineUrl('/playground/v/s2/feybon-playground.js');
		const queue = queueFor({ themeBase: '/playground/v/s2/palettes/', source: '$x$', foundryUsed: true });
		// clip, hide, the shells, compose, present, read, the chart kernels, the plugin library, Foundry, then the theme, one step per font, then backup and restore.
		expect(queue).toHaveLength(12 + WARM_FONT_FILES.length);
		await queue[9].load();
		expect(fetch.mock.calls.map(([u]) => u)).toContain(`/playground/v/s2/palettes/${PREPARED_THEME_FILE}`);
	});

	it('warms no font under Save-Data', () => {
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
		expect(queueFor({ themeBase: '/playground/v/f3/palettes/' })).toHaveLength(4);
	});

	it('warms no font without a themeBase', () => {
		expect(queueFor({ themeBase: null })).toHaveLength(8);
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
		const queue = queueFor({ themeBase: '/playground/v/sh1/palettes/' });
		await queue[2].load();
		const urls = fetch.mock.calls.map(([u]) => String(u));
		expect(urls).toEqual([`${location.origin}/playground/v/sh1/${CAPTURE_FRAME_FILE}`, `${location.origin}/playground/v/sh1/${PLAYER_FRAME_FILE}`]);
	});
});

