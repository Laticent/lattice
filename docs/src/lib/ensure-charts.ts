// CHART KERNELS ON DEMAND (engineering/decisions/2026-10-14-engine-spine.md §3.2).
//
// The ESM engine ships with no chart kernels: 24 of them are 178KB gz, and a deck uses a few. Each is
// its own module beside the engine (`esm/chart-<layout>.js`); importing it registers the kernel. The
// engine's render is synchronous, so the kernels a deck needs are loaded ABOVE it, in renderMarkdown,
// the way KaTeX and the fence grammars are.
//
// A failure is never quiet. The browser caches a failed `import()` for the page's lifetime, so a lost file is asked for once
// more in a second folder (engine-module.ts). A tab that outlived a deploy (each deploy replaces `/playground/v/<hash>/`)
// cannot get the kernel back even so, and
// drawing the chart as its source list would be a confident wrong answer. So a failed load throws a
// ChunkLoadError, which the hosts already turn into "part of the app didn't load" with a reload offer.

import { chunkLoadMessage } from './chunk-load';
import { SAFE_CHUNK, sameOriginAsset } from './engine-base';
import { engineModuleBase, secondFolder } from './engine-module';

const loads = new Map<string, Promise<void>>();
const CALLOUT_ENTRY = 'callout-place.js';
const POSITIONAL_ENTRY = 'positional.js';
let chunkList: Promise<Record<string, string[]>> | null = null;

/** esm/chunks.json: each entry's static chunks, so all of them start downloading at once. */
function chunksFor(base: string): Promise<Record<string, string[]>> {
	if (!chunkList) {
		chunkList = fetch(`${base}esm/chunks.json`)
			.then((r) => (r.ok ? r.json() : { entries: {} }))
			.then((j: { entries?: Record<string, string[]> }) => j.entries ?? {})
			.catch(() => ({}));
	}
	return chunkList;
}

const preloaded = new Set<string>();

/**
 * Hint every static chunk of `entry` at once, so the module graph is not discovered one level per
 * round trip. Each address is resolved as a URL and must stay on this page's origin, and each name
 * must be a plain chunk file name, so nothing read from the page or from chunks.json can steer it.
 */
export async function preloadEntry(base: string, entry: string): Promise<void> {
	if (typeof document === 'undefined') return;
	const chunks = (await chunksFor(base))[entry] ?? [];
	for (const file of chunks) {
		const url = sameOriginAsset(base, `esm/${file}`);
		if (!url || !SAFE_CHUNK.test(file) || preloaded.has(url.href)) continue;
		preloaded.add(url.href);
		const link = document.createElement('link');
		link.rel = 'modulepreload';
		link.href = url.href;
		document.head.appendChild(link);
	}
}

function chunkLoadError(cause: unknown): Error {
	const err = new Error(chunkLoadMessage(), { cause });
	err.name = 'ChunkLoadError';
	return err;
}

/**
 * The folder the charts come from once one of them was lost (engine-module.ts), or null for the engine's own. All of them, and the
 * callout layer, come from ONE folder: they share files that hold state, so when one moves the others are loaded again beside it.
 */
let chartFolder: string | null = null;

/** Load these entries beside the engine, once each, and all charts once more from a second folder when one is lost. */
async function ensureEntries(entries: readonly string[], second = true): Promise<void> {
	const base = chartFolder ?? engineModuleBase();
	if (!base) throw chunkLoadError(new Error('the engine has not loaded'));
	const wanted = entries.map((entry) => {
		let p = loads.get(entry);
		if (!p) {
			void preloadEntry(base, entry);
			const url = /^[a-z0-9-]+\.js$/.test(entry) ? sameOriginAsset(base, `esm/${entry}`) : null;
			p = url ? import(/* @vite-ignore */ url.href).then(() => undefined) : Promise.reject(new Error(`not an engine asset: ${entry}`));
			loads.set(entry, p);
		}
		return p;
	});
	try {
		await Promise.all(wanted);
	} catch (cause) {
		// Another caller moved the charts while this one waited.
		if ((chartFolder ?? engineModuleBase()) !== base) return ensureEntries(entries, second);
		const folder = second ? secondFolder(base) : null;
		if (!folder) {
			// Not kept: a later call (the preview's Retry) tries again.
			for (const entry of entries) loads.delete(entry);
			throw chunkLoadError(cause);
		}
		const all = [...new Set([...loads.keys(), ...entries])];
		chartFolder = folder;
		loads.clear();
		return ensureEntries(all, false);
	}
}

/**
 * Load the kernels for these chart layouts. Resolves at once for none (every deck without a chart,
 * and every page on the single-file engine, which carries them all). Rejects with a ChunkLoadError
 * when one will not load.
 */
export async function ensureCharts(layouts: readonly string[]): Promise<void> {
	if (layouts.length) await ensureEntries(layouts.map((layout) => `chart-${layout}.js`));
}

/**
 * Load the half of the callout layer that draws a note, for a deck that writes one. Every chart kernel
 * reads callouts through it, and none carries it (it is `legend-svg.js` and the lane and marker code),
 * so a deck with no `@callout` never downloads it. Resolves at once when the engine says nothing is
 * needed. Rejects with a ChunkLoadError: a chart drawn without the callouts its author wrote is a
 * confident wrong answer, the same as a chart drawn as its source list.
 */
export async function ensureCalloutLayer(needed: boolean): Promise<void> {
	if (needed) await ensureEntries([CALLOUT_ENTRY]);
}

/**
 * Load the positional rewrite (lib/core/positional-css.mjs) for a deck that could hold a positional rule, before the
 * synchronous render (engineering/decisions/2026-12-22-positional-css.md). Resolves at once for every other deck and
 * on the single-file engine, which carries it. Rejects with a ChunkLoadError when it will not load: a positional rule
 * on the wrong slide would be a confident wrong answer.
 */
export async function ensurePositional(needed: boolean): Promise<void> {
	if (needed) await ensureEntries([POSITIONAL_ENTRY]);
}

/** For tests. */
export function resetChartLoads(): void {
	loads.clear();
	chartFolder = null;
	preloaded.clear();
	chunkList = null;
}
