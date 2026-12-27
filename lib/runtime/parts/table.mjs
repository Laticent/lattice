// lib/runtime/parts/table.mjs — the PARTS of the docs preview runtime: code only some slides need, each its own file.
//
// The preview runtime used to carry everything any slide could ask for: the graph-layout kernel, the picture-callout
// placer, Mermaid's pass, the tile packer, rough.js, the QR encoder. That was over a third of its bytes, compiled by a phone
// before its first slide, for slides that mostly need none of it. tools/build-runtime.js now builds each part as a
// classic script beside the preview runtime (docs/scripts/sync-playground-assets.mjs stages them), and the runtime holds
// a small stand-in for each (parts-lazy.js, tools/runtime-parts.js). The full runtime (exports, VS Code, Marp) keeps
// everything inline and is byte for byte what it was.
//
// WHO LOADS A PART, in order:
//   1. The host that writes a preview document puts the tags its HTML needs AHEAD of the runtime's (`partTags`), so the
//      first pass finds the part there, exactly as if it were inline.
//   2. A host that patches a live document waits for a missing part before it swaps the slide in (`partsBeforePatch`);
//      the old slide stays up meanwhile, so nothing arrives late on screen.
//   3. The runtime loads what a host missed, then runs its pass again (parts-lazy.js `ensureParts`).
//   4. The Studio's warm-up fetches every part once the first slide is up, so the next need reads the cache, offline too.
//
// Plain data and pure functions: the runtime, the docs hosts and the build all read this one table.

import { RUNTIME_DRAWN_FENCE_CODE, RUNTIME_DRAWN_FENCES } from '../../plugins/drawn.generated.mjs';

/**
 * One row per part.
 *   name    the key on `globalThis.FeybonRuntimeParts`, and the file's name
 *   marks   strings: the engine's HTML holds one of them whenever a slide needs the part. A SUPERSET test, cheap on a string:
 *           a false hit costs one small file, a miss costs a late redraw (test/unit/runtime/runtime-parts.test.js holds it
 *           to `select` over the gallery).
 *   select  the exact question, asked of the live document by the runtime
 *   after   parts that must be there first
 *   engine  (optional) a library file the part's slides also need, and the global it sets
 *   drawn   (optional) skip an element that already holds this
 * @type {ReadonlyArray<{name:string,marks:readonly string[],select:string,after:readonly string[],engine?:{file:string,global:string},drawn?:string}>} */
export const PARTS = Object.freeze([
	{
		// The flowchart's and state chart's layout, and the Trama kernel both lay out with.
		name: 'graph',
		marks: ['data-fc-model', 'data-sc-model'],
		select: '.flowchart-figure[data-fc-model], .state-chart-figure[data-sc-model]',
		after: [],
		// The layout engine these charts read off the page (lib/runtime/index.js `ensureDagre`). A host sends it with its
		// `dagreUrl`; a patch waits for it too, or the chart shows on the fallback grid and then jumps.
		engine: { file: 'feybon-dagre.js', global: '__feybonDagre' },
	},
	{
		// Callouts on a picture. It routes its leaders with the graph part's Trama, so there is one copy.
		name: 'callouts',
		marks: ['picture-callouts'],
		select: 'ol.picture-callouts[data-cartiglio]',
		after: ['graph'],
	},
	{
		// The browser half of every plugin that draws its own fences (Mermaid's today), from the plugin registry. NEVER name a
		// part after a plugin: Mermaid's pass takes any `<script src>` holding its name for the host's own library tag, waits
		// for that instead of loading the library, and gives the author back their source.
		name: 'drawn',
		marks: RUNTIME_DRAWN_FENCES.map((f) => `language-${f}`),
		select: RUNTIME_DRAWN_FENCE_CODE,
		after: [],
	},
	// The photo and logo packers.
	{ name: 'tiles', marks: ['collage', 'logo-wall'], select: 'section.collage, section.logo-wall', after: [] },
	// The sketch finish's hand-drawn lines (rough.js).
	{ name: 'ink', marks: ['sketch'], select: 'section:is(.sketch, .sketch-headings)', after: [] },
	{
		// The QR cards. NO MARKS: the engine draws every code before a preview sees it, so no host sends this file ahead.
		// Only a card the engine did not draw asks for it.
		name: 'qr',
		marks: [],
		select: 'section.wifi, section.contact, section.gift-card, section.qr',
		drawn: '.qr-card, .qr-figure',
		after: [],
	},
].map(Object.freeze));

/** A part's file name, beside the preview runtime. */
export const partFile = (name) => `feybon-part-${name}.js`;

/** Names in table order with everything each one needs ahead of it, no repeats. */
export function withNeeds(names) {
	const out = [];
	const add = (name) => {
		const part = PARTS.find((p) => p.name === name);
		if (!part) return;
		for (const n of part.after) add(n);
		if (!out.includes(name)) out.push(name);
	};
	for (const name of names) add(name);
	return out;
}

/** The parts whose marks engine HTML holds. */
const markedIn = (html) => PARTS.filter((p) => p.marks.some((m) => html.includes(m))).map((p) => p.name);

/** The parts engine HTML asks for, in load order. */
export function partsForHtml(html) {
	return withNeeds(markedIn(html));
}

/** Every part's URL beside a runtime URL ('' for a runtime with no URL gives none). */
export function partUrls(runtimeUrl, names = PARTS.map((p) => p.name)) {
	if (!runtimeUrl) return [];
	const path = runtimeUrl.split('?')[0].split('#')[0];
	const dir = path.slice(0, path.lastIndexOf('/') + 1);
	return names.map((n) => dir + partFile(n));
}

/**
 * The `<script>` tags a preview document needs AHEAD of its runtime tag. `attrs` goes on every tag (a frame's nonce,
 * with its leading space).
 */
export function partTags(html, runtimeUrl, attrs = '') {
	return partTagsFor(partsForHtml(html), runtimeUrl, attrs);
}

/** The same tags, for a host that already knows the parts (the Playground's filmstrip writes only some of its slides). */
export function partTagsFor(names, runtimeUrl, attrs = '') {
	return partUrls(runtimeUrl, names).map((u) => `<script${attrs} src="${u.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></script>`).join('');
}

/**
 * Before swapping `html` into a LIVE preview document: null when its runtime already holds every part (the usual case, and
 * then the caller must not wait), else a promise that settles once they are loaded, or have failed or run out of time.
 * `win` is the frame's window. The answer comes from the runtime's own function, never from a deck's named element.
 * `rewrites`: the parts whose first slide makes this host write a new document instead, so waiting for one is wasted.
 */
export function partsBeforePatch(win, html, rewrites = []) {
	try {
		if (!win || !Object.hasOwn(win, '__feybonPartsFor') || typeof win.__feybonPartsFor !== 'function') return null;
		return win.__feybonPartsFor(markedIn(html).filter((n) => !rewrites.includes(n)));
	} catch {
		return null; // a frame that went away, or another origin's
	}
}
