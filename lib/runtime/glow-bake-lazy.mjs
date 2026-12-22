// lib/runtime/glow-bake-lazy.mjs — the glow bake as the docs PREVIEW runtime carries it: a loader, not the bake.
//
// The bake (lib/runtime/glow-bake.mjs and lastra's palette writer, about 2.4 KB gzipped) runs only on a live screen under
// 2x showing a radial-glow finish. Every docs route that loads the engine would otherwise carry it, and it put the route
// budget's engineJsGz past its ceiling. So tools/build-runtime.js swaps this file in for the preview runtime, builds the
// bake as its own file (dist/lattice-glow-bake-min.js, global `LatticeGlowBake`), and docs/scripts/sync-playground-assets.mjs
// stages it beside lattice-runtime.js, the way the dagre and Mermaid libraries sit beside it. The full runtime (the CLI's
// fluid viewer, VS Code) keeps the bake inline. A runtime with no script URL of its own (inlined) keeps the CSS glow.

// Read while the runtime's own <script> runs (this module is evaluated synchronously inside it); a non-script reads null.
const OWN_SRC = (() => {
	if (typeof document === 'undefined') return '';
	const s = document.currentScript;
	return typeof HTMLScriptElement !== 'undefined' && s instanceof HTMLScriptElement ? s.src : '';
})();

let loading = null;

/** Same contract as glow-bake.mjs `bakeGlows`: loads the bake from beside the runtime once, then runs it (with its worker). */
export async function bakeGlows(doc, opts) {
	const win = doc.defaultView;
	// The bake file's URL also starts its worker, so the drawing happens off the page's main thread.
	const src = OWN_SRC ? new URL('lattice-glow-bake.js', OWN_SRC).href : '';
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
