// vitest's stand-in for inline-editors-source.js (docs/vitest.config.ts): the pill editor's kernels from the source,
// which the browser loads as esm/inline-editors.js. Required, not imported: inline-editors.js is CommonJS with its own
// require, which docs/src may not import (vite-cjs-lib-dev.test.ts). The build adds the engine's CSS for the objects
// (tools/inline-object-css.js), which a DOM without layout has no use for, so it is empty here.

import { createRequire } from 'node:module';

const inlineEditors = createRequire(import.meta.url)('../../../lib/authoring/inline-editors.js');

export async function loadInlineEditors() {
	return { ...inlineEditors, objectCss: { names: [], rules: [], contextClasses: [] } };
}
