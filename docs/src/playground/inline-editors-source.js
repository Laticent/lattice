// WHERE COMPOSE'S PILL EDITOR KERNELS COME FROM, in the browser: `esm/inline-editors.js`, an entry of the ESM engine
// build beside `esm/lint.js` (tools/build-playground.js). Compose needs them at boot (a pill is drawn as an object only
// once they are in), so they are their own load: through the lint core they cost its whole 256 KB on the main thread
// at the Studio's boot, and on their own about 8 KB, since nearly every module they read is already in the engine's
// chunks (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4). The build adds `objectCss`, the engine's CSS for
// the objects they draw, about 9 KB gzipped (tools/inline-object-css.js). Loaded from the engine's versioned directory,
// so those chunks are the modules the page has already fetched and parsed.
//
// vitest swaps this file for inline-editors-source.vitest.js (docs/vitest.config.ts): the same module, from the source.

import { chunkLoadMessage } from '@/lib/chunk-load';
import { sameOriginAsset } from '@/lib/engine-base';
import { engineModuleBase, withSecondFolder } from '@/lib/engine-module';
import { preloadEntry } from '@/lib/ensure-charts';

/* global __FEYBON_ASSET_BASE__ */

/** @type {Promise<any> | null} */
let loading = null;

/**
 * The kernels (lib/authoring/inline-editors.js's exports), loaded once. Rejects with a ChunkLoadError when they will not
 * load; a failed load is not kept, so a later call tries again.
 * @returns {Promise<any>}
 */
export function loadInlineEditors() {
	loading ??= (async () => {
		const base = engineModuleBase() ?? __FEYBON_ASSET_BASE__;
		const url = sameOriginAsset(base, 'esm/inline-editors.js');
		try {
			if (!url) throw new Error(`the pill editor's kernels are not an asset of this page: ${base}esm/inline-editors.js`);
			void preloadEntry(base, 'inline-editors.js');
			const mod = await withSecondFolder(url.href, (href) => import(/* @vite-ignore */ href));
			return mod.default ?? mod;
		} catch (cause) {
			loading = null;
			const err = new Error(chunkLoadMessage(), { cause });
			err.name = 'ChunkLoadError';
			throw err;
		}
	})();
	return loading;
}
