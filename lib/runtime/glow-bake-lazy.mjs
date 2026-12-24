// lib/runtime/glow-bake-lazy.mjs — the glow bake as the docs PREVIEW runtime carries it: a loader, not the bake.
//
// The bake (lib/runtime/glow-bake.mjs and lastra's palette writer, about 2.4 KB gzipped) runs only on a live screen under
// 2x showing a radial-glow finish. Every docs route that loads the engine would otherwise carry it, and it put the route
// budget's engineJsGz past its ceiling. So tools/build-runtime.js swaps this file in for the preview runtime, builds the
// bake as its own file (dist/lattice-glow-bake-min.js, global `LatticeGlowBake`), and docs/scripts/sync-playground-assets.mjs
// stages it beside lattice-runtime.js, the way the dagre and Mermaid libraries sit beside it. The full runtime (the CLI's
// fluid viewer, VS Code) keeps the bake inline. A runtime with no script URL of its own (inlined) keeps the CSS glow.

// The first-paint pass runs before the bake file has loaded too: it shows a picture decoded here and starts decoding the
// rest, so it needs no bake (glow-first-paint.mjs).
export { applyAtFirstPaint, glowBakeAllowed } from './glow-first-paint.mjs';

let loading = null;

/**
 * Same contract as glow-bake.mjs `bakeGlows`, plus `opts.src`: the runtime's own script URL (index.js `OWN_SCRIPT`, a real
 * <script> only). Loads the bake from beside the runtime once (async: it never holds a paint), then runs it.
 */
export async function bakeGlows(doc, opts = {}) {
	const win = doc.defaultView;
	// The bake file's URL also starts its worker, so the drawing happens off the page's main thread.
	const src = opts.src ? new URL('lattice-glow-bake.js', opts.src).href : '';
	if (!win.LatticeGlowBake) {
		if (!src) return;
		loading ||= new Promise((settle) => {
			const tag = doc.createElement('script');
			tag.src = src;
			tag.onload = settle;
			tag.onerror = settle;
			(doc.head || doc.documentElement).appendChild(tag);
		});
		await loading;
		if (!win.LatticeGlowBake) return;
	}
	return win.LatticeGlowBake.bakeGlows(doc, { ...opts, workerSrc: src });
}
