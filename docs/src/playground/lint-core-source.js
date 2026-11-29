// WHERE THE LINT CORE COMES FROM, in the browser: `esm/lint.js`, an entry of the ESM engine build
// beside `esm/engine.js` (engineering/decisions/2026-10-14-engine-spine.md §10). Loaded from the
// same versioned directory as the engine, so every chunk the two have in common (markdown-it, the
// lib/core readers) is one module the page has already fetched and parsed, not a second copy.
//
// The lint core keeps its OWN boundary parser inside that build (tools/build-playground.js
// `lintEntryPlugin`), so narrowing it to the deck's plugin admission never touches the engine's.
//
// vitest swaps this file for lint-core-source.vitest.js (docs/vitest.config.ts), which loads the
// authoring-core.generated.js (built on install, not committed): the same entry, built for Node.

import { chunkLoadMessage } from '@/lib/chunk-load';
import { engineBase, sameOriginAsset } from '@/lib/engine-base';
import { preloadEntry } from '@/lib/ensure-charts';

/* global __LATTICE_ASSET_BASE__ */

// The engine's own directory once the page has loaded it; the build's asset directory before
// then (a surface can reach the lint before the engine). Both name the same files.
const lintCoreBase = () => engineBase() ?? __LATTICE_ASSET_BASE__;

/** The lint core's address, or null when it is not an asset of this page. The Studio's lint worker
 *  (studio/lint/lint-worker.js) imports the same file, so the browser fetches and caches it once. */
export function lintCoreUrl() {
	return sameOriginAsset(lintCoreBase(), 'esm/lint.js')?.href ?? null;
}

/** The lint core's module namespace. Rejects with a ChunkLoadError when it will not load. */
export function loadLintCore() {
	return loadEntry(lintCoreBase(), 'lint.js', lintCoreUrl());
}

/** The inline editors share the engine's ESM chunks and do not need the lint parser or its admission switch. */
export async function loadInlineEditors() {
	const base = lintCoreBase();
	const mod = await loadEntry(base, 'inline-editors.js', sameOriginAsset(base, 'esm/inline-editors.js')?.href ?? null);
	return mod.default;
}

/** @param {string} base @param {string} entry @param {string | null} url */
async function loadEntry(base, entry, url) {
	try {
		if (!url) throw new Error(`the module is not an asset of this page: ${base}esm/${entry}`);
		void preloadEntry(base, entry);
		return await import(/* @vite-ignore */ url);
	} catch (cause) {
		const err = new Error(chunkLoadMessage(), { cause });
		err.name = 'ChunkLoadError';
		throw err;
	}
}
