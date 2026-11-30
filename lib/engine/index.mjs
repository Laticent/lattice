/**
 * The package's public entry: an ES module in front of the CommonJS engine.
 *
 * `@laticent/lattice` and `@laticent/lattice/engine` resolve here (packages/lattice/package.json
 * `exports`). The engine itself stays CommonJS until the conversion after 1.0
 * (followups.d/3500-p1-engine-es-modules.md). The owner chose on 2026-11-30 to ship this entry
 * first, so users meet the final format at 1.0 and the inside converts later.
 *
 * - `import { render } from '@laticent/lattice'` works: every name is a named export.
 * - `import lattice from '@laticent/lattice'` gets the engine object, as before.
 * - `require('@laticent/lattice')` returns that same object, not a namespace: Node hands back the
 *   export named 'module.exports' from require(esm) (Node 22.12+; our floor is 22.13).
 *
 * The names must match what lib/engine/index.js exports, exactly.
 * test/unit/engine/package-entry.test.js fails when they drift. Keep this file free of top-level
 * await: require(esm) refuses an async graph (ERR_REQUIRE_ASYNC_MODULE).
 */
import api from './index.js';

export default api;
export { api as 'module.exports' };

export const {
	createEngine,
	render,
	geometry,
	paneOrientations,
	addThemes,
	hasTheme,
	languages,
	referenceTargets,
	stripDebugAttrs,
} = api;
