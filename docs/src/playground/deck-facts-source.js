// WHERE THE STUDIO'S DECK FACTS COME FROM, in the browser: `esm/deck-facts.js`, lib/core/deck-facts.mjs as an entry of
// the ESM engine build beside `esm/lint.js` (tools/build-playground.js). deck-facts reads CommonJS modules with their own
// requires, which the docs dev server cannot serve (vite-cjs-lib-dev.test.ts); from the engine's versioned directory it
// is one load. Its lente-host is the build's copy, not the page's: the caller installs `DECK_FACTS_RULES` into the
// page's own (deck-facts-store.ts).
//
// vitest swaps this file for deck-facts-source.vitest.js (docs/vitest.config.ts): the same entry, from the source.

import { chunkLoadMessage } from '@/lib/chunk-load';
import { sameOriginAsset } from '@/lib/engine-base';
import { engineModuleBase, withSecondFolder } from '@/lib/engine-module';
import { preloadEntry } from '@/lib/ensure-charts';

/* global __FEYBON_ASSET_BASE__ */

/** @type {Promise<typeof import('../../../lib/core/deck-facts.mjs')> | null} */
let loading = null;

/**
 * deck-facts.mjs's exports, loaded once. Rejects with a
 * ChunkLoadError when they will not load; a failed load is not kept, so a later call tries again.
 * @returns {Promise<typeof import('../../../lib/core/deck-facts.mjs')>}
 */
export function loadDeckFacts() {
	loading ??= (async () => {
		const base = engineModuleBase() ?? __FEYBON_ASSET_BASE__;
		const url = sameOriginAsset(base, 'esm/deck-facts.js');
		try {
			if (!url) throw new Error(`the deck facts are not an asset of this page: ${base}esm/deck-facts.js`);
			void preloadEntry(base, 'deck-facts.js');
			return await withSecondFolder(url.href, (href) => import(/* @vite-ignore */ href));
		} catch (cause) {
			loading = null;
			const err = new Error(chunkLoadMessage(), { cause });
			err.name = 'ChunkLoadError';
			throw err;
		}
	})();
	return loading;
}
