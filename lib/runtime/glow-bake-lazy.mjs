// lib/runtime/glow-bake-lazy.mjs — the glow bake as the docs PREVIEW runtime carries it: a loader, not the bake.
//
// The bake (lib/runtime/glow-bake.mjs and lastra's palette writer, about 2.4 KB gzipped) runs only on a live screen under
// 2x showing a radial-glow finish. Every docs route that loads the engine would otherwise carry it, and it put the route
// budget's engineJsGz past its ceiling. So tools/build-runtime.js swaps this file in for the preview runtime, builds the
// bake as its own file (dist/feybon-glow-bake-min.js, global `FeybonGlowBake`), and docs/scripts/sync-playground-assets.mjs
// stages it beside feybon-runtime.js, the way the dagre and Mermaid libraries sit beside it. The full runtime (the CLI's
// fluid viewer, VS Code) keeps the bake inline. A runtime with no script URL of its own (inlined) keeps the CSS glow.

import { storeHost } from './glow-first-paint.mjs';

// The first-paint pass runs before the bake file has loaded too: it shows a picture decoded here and starts decoding the
// rest, so it needs no bake (glow-first-paint.mjs).
export { applyAtFirstPaint, glowBakeAllowed } from './glow-first-paint.mjs';

/**
 * Whether the page around this preview allows a bake: true, false, or a promise of either while it has not decided. A page
 * that sorts devices into tiers answers through `__feybonGlowGate` on its window (docs/src/lib/device-gate.ts), because a
 * first visit writes its first slide before the tier is known, and the pictures are about 100 MB a lite device must not
 * spend. A page with no gate, or one on another origin, allows it. Until a promise settles the slide keeps its CSS glow.
 */
function hostAllows(win) {
	try {
		return storeHost(win).__feybonGlowGate?.() ?? true;
	} catch {
		return true;
	}
}

let loading = null;

/**
 * Same contract as glow-bake.mjs `bakeGlows`, plus `opts.src`: the runtime's own script URL (index.js `OWN_SCRIPT`, a real
 * <script> only). Loads the bake from beside the runtime once (async: it never holds a paint), then runs it.
 *
 * The page is asked only before that load. A device that drops to lite later keeps the bake it has: its pass is also what
 * keeps the glow of the slide on screen through an edit, and lets old pictures go. The next frame written asks again.
 */
export async function bakeGlows(doc, opts = {}) {
	const win = doc.defaultView;
	// The bake file's URL also starts its worker, so the drawing happens off the page's main thread.
	const src = opts.src ? new URL('feybon-glow-bake.js', opts.src).href : '';
	if (!win.FeybonGlowBake) {
		if (!src) return;
		const allowed = hostAllows(win);
		if (allowed !== true) {
			if (!(await allowed) || !doc.defaultView) return;
			opts = { ...opts, inPlace: false }; // the edit this pass followed is long painted
		}
		loading ||= new Promise((settle) => {
			const tag = doc.createElement('script');
			tag.src = src;
			tag.onload = settle;
			tag.onerror = settle;
			(doc.head || doc.documentElement).appendChild(tag);
		});
		await loading;
		if (!win.FeybonGlowBake) return;
	}
	return win.FeybonGlowBake.bakeGlows(doc, { ...opts, workerSrc: src });
}
