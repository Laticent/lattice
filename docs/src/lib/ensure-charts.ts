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
import { engineModuleBase, secondFolder, secondTryFailed } from './engine-module';

const importEntry = (href: string): Promise<unknown> => import(/* @vite-ignore */ href);
let importModule = importEntry;
/** For tests: stand in for the browser's module loading. `null` puts the real one back. */
export function __setChartImportForTests(fn: ((href: string) => Promise<unknown>) | null): void {
	importModule = fn ?? importEntry;
}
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

// WHERE EACH CHART CAME FROM. A lost chart is loaded from a second folder (engine-module.ts), beside the ones that already work, which
// stay as they are. They all register with the one engine, but each folder has its own copy of the callout layer.
const cameFrom = new Map<string, string>();
/** The folder for what is lost from this one, so that several lost files share it. */
const nextFolder = new Map<string, string>();
/** Where the next chart is asked for: the last folder that worked, or null for the engine's own. */
let home: string | null = null;

function load(base: string, entry: string): Promise<void> {
	const url = /^[a-z0-9-]+\.js$/.test(entry) ? sameOriginAsset(base, `esm/${entry}`) : null;
	if (!url) return Promise.reject(new Error(`not an engine asset: ${entry}`));
	let p = loads.get(url.href);
	if (!p) {
		void preloadEntry(base, entry);
		p = importModule(url.href).then(() => undefined);
		loads.set(url.href, p);
		// Not kept: a later call tries again.
		p.catch(() => loads.delete(url.href));
	}
	return p;
}

/** Load `entry` from `base`, or it and what has to be beside it from a second folder. Resolves to the folder it came from. */
async function bring(entry: string, base: string, beside: readonly string[] = []): Promise<string> {
	try {
		await load(base, entry);
		return base;
	} catch (cause) {
		const file = `esm/${entry}`;
		const second = secondFolder(base + file)?.slice(0, -file.length);
		if (!second) throw chunkLoadError(cause);
		const folder = nextFolder.get(base) ?? second;
		nextFolder.set(base, folder);
		try {
			await Promise.all([entry, ...beside].map((e) => load(folder, e)));
		} catch (e) {
			secondTryFailed(base + file);
			nextFolder.delete(base);
			throw chunkLoadError(e);
		}
		home = folder;
		return folder;
	}
}

function currentFolder(): string {
	const base = home ?? engineModuleBase();
	if (!base) throw chunkLoadError(new Error('the engine has not loaded'));
	return base;
}

/**
 * Load the kernels for these chart layouts. Resolves at once for none (every deck without a chart,
 * and every page on the single-file engine, which carries them all). Rejects with a ChunkLoadError
 * when one will not load.
 */
export async function ensureCharts(layouts: readonly string[]): Promise<void> {
	const missing = layouts.map((layout) => `chart-${layout}.js`).filter((entry) => !cameFrom.has(entry));
	if (!missing.length) return;
	const base = currentFolder();
	await Promise.all(missing.map(async (entry) => cameFrom.set(entry, await bring(entry, base))));
}

/**
 * Load the half of the callout layer that draws a note, for a deck that writes one. Every chart kernel
 * reads callouts through it, and none carries it (it is `legend-svg.js` and the lane and marker code),
 * so a deck with no `@callout` never downloads it. Resolves at once when the engine says nothing is
 * needed. Rejects with a ChunkLoadError: a chart drawn without the callouts its author wrote is a
 * confident wrong answer, the same as a chart drawn as its source list.
 */
export async function ensureCalloutLayer(needed: boolean): Promise<void> {
	if (!needed) return;
	const folders = cameFrom.size ? new Set(cameFrom.values()) : [currentFolder()];
	for (const base of folders) {
		const charts = [...cameFrom].filter(([, from]) => from === base).map(([entry]) => entry);
		const folder = await bring(CALLOUT_ENTRY, base, charts);
		for (const entry of charts) cameFrom.set(entry, folder);
	}
}

/**
 * Load the positional rewrite (lib/core/positional-css.mjs) for a deck that could hold a positional rule, before the
 * synchronous render (engineering/decisions/2026-12-22-positional-css.md). Resolves at once for every other deck and
 * on the single-file engine, which carries it. Rejects with a ChunkLoadError when it will not load: a positional rule
 * on the wrong slide would be a confident wrong answer.
 */
export async function ensurePositional(needed: boolean): Promise<void> {
	if (needed) await bring(POSITIONAL_ENTRY, currentFolder());
}

/** For tests. */
export function resetChartLoads(): void {
	loads.clear();
	cameFrom.clear();
	nextFolder.clear();
	home = null;
	preloaded.clear();
	chunkList = null;
}
