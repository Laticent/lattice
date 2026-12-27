// Studio → Stage glue. Builds the single-slide STAGE document the audience
// window shows, from the Studio's own full-deck render (share-export's
// buildDeckRender) — so the projected slide is pixel-identical to the Studio's
// live preview. The window/postMessage machinery lives in the shared kernel
// (present/stage-window.js); this module only assembles the inputs (engine
// render + the vendored fonts + KaTeX/Mermaid/a11y assets) the way
// single-slide-render.ts does for the in-page preview.

import { nextTask } from '@laticent/squadra';
import { resolveTokenColor, stageChromeDecls, stageMotionDecls } from '@/components/studio/present/stage-chrome.js';
import { buildStageDoc } from '@/components/studio/present/stage-window.js';
import { A11Y_DEFS } from '@/playground/deck-preview.js';
import { currentPaletteMode, type SingleSlideOptions } from '@/playground/single-slide-render';
import { getFrontMatter } from '../../lib/front-matter';
import { liveMediaAttr } from '../../lib/live-media-attr';
import { type ExtraTheme, liveDeckRender } from './deck-render';

/** `#rrggbb` → [r,g,b]. The letterbox is ours and always a literal, so this is all it needs. */
function hexRgb(hex: string): [number, number, number] {
	const h = hex.replace('#', '');
	return [Number.parseInt(h.slice(0, 2), 16), Number.parseInt(h.slice(2, 4), 16), Number.parseInt(h.slice(4, 6), 16)];
}

/** The last document built, and what it was built from: reopening Present on an unchanged deck reuses it. */
let last: { from: readonly unknown[]; doc: string } | null = null;

/**
 * Render the FULL deck and wrap it as a standalone Stage document. `source` is the
 * deck markdown (front-matter + the slides currently being presented). Resolves to
 * the self-contained doc string + the slide total. Honors a saved library theme
 * (`extraTheme`) and the active palette/mode, exactly like the live preview.
 * `modeOverride` pins the render mode (a deck-dark deck stays dark regardless of the
 * site light/dark), mirroring DeckPreview's own modeOverride.
 */
export async function buildStageDocument(options: SingleSlideOptions, source: string, total: number, paletteOverride?: string, extraTheme?: ExtraTheme, extraCss?: string, modeOverride?: 'light' | 'dark', token = '', webOrigins: string[] = []): Promise<{ doc: string; total: number; bg: string }> {
	const { palette, mode: docMode } = currentPaletteMode(paletteOverride);
	const mode = modeOverride ?? docMode;
	// The Library photos as this tab's own `blob:` URLs: the Stage is a same-origin window this tab wrote and
	// holds, so it can load them, and its document stays the deck's size instead of the photos' (an 18-photo deck:
	// 34.2 MB → under 1 MB). The preview's extra CSS carries the asset stamp, so a Library change that revokes a
	// URL also rebuilds this document (PresentOverlay's Stage effect keys on `extraCss`).
	const render = await liveDeckRender(options, source, palette, mode, extraTheme, extraCss);
	// The render and the document around it are two tasks, so a press between them is answered.
	await nextTask();
	// THE LETTERBOX, and it is dark in BOTH modes on purpose: a projected deck sits on a
	// black surround whatever the app is set to. Returned as well as baked in, because the
	// audience chrome is painted ON it — its ink has to be resolved against this color and
	// not against the app's background (`paintStageTokens`).
	const bg = mode === 'dark' ? '#0c0c0c' : '#15110d';
	const chromeDecls = stageChromeDecls(hexRgb(bg), resolveTokenColor(document.documentElement, '--accent')) + stageMotionDecls(document.documentElement);
	// `render` stands for the deck, the look and the Library's photos: a change to any of them is a new render (`liveDeckRender`).
	// The device tier can settle after the first build, and `buildStageDoc` writes it in.
	const from = [render, token, chromeDecls, webOrigins.join(' '), liveMediaAttr()];
	if (last && from.every((v, i) => v === last?.from[i])) return { doc: last.doc, total, bg };
	const doc = buildStageDoc({
		// The deck's declared language, like every other surface that builds a document from
		// this source. The Stage is what an AUDIENCE looks at, so it is the last place that
		// should ship without one.
		lang: getFrontMatter(source, 'lang') || 'en',
		html: render.html,
		width: render.geom.w,
		height: render.geom.h,
		bg,
		// Register the vendored faces first (the engine's @import is inert inside an
		// isolated srcdoc — the same reason single-slide-render injects fontCss).
		// Local-component CSS (extraCss) rides last inside `render.css`, so the deck's `.<name>` slides
		// are styled on the Stage too.
		css: render.fontCss + render.css,
		// What a person wrote, for the frame policy's web references, as the slide preview asks it
		// (single-slide-render.ts `webBlocked`): the engine's own sheet makes none, and reading its 1.5 MB froze the open.
		authoredCss: [render.authorCss ?? '', extraTheme?.css ?? '', extraCss ?? ''],
		runtimeUrl: render.runtimeUrl,
		// A plugin's document stylesheet (KaTeX's) is read from beside `runtimeUrl` by buildStageDoc
		// (lib/plugins/plugin-assets.mjs), only when the stage holds the plugin's output, so a plain
		// deck's Stage pulls nothing; Mermaid's library likewise loads from beside the runtime. There is
		// deliberately NO jsdelivr fallback: without a runtime URL the math goes unstyled, which is
		// visible, rather than quietly reaching a third party. See deck-preview.js's note.
		// Same shape for the dagre layout engine. buildStageDoc re-checks the marker on its
		// own sanitized html, so this narrowing is the cheap early-out, not the guarantee.
		dagreUrl: render.html.includes('data-sc-model') || render.html.includes('data-fc-model') ? options.dagreUrl || '' : '',
		a11yDefs: A11Y_DEFS,
		// The projected window, not an iframe: this is what adds the audience-chrome
		// hosts, the opener handshake and the `f` fallback (see buildStageDoc).
		standalone: true,
		// EDGE TO EDGE: no pad around the slide. The pad is a frame for a slide shown INSIDE something (an iframe in the
		// Studio); the Stage is the whole display, and a margin of letterbox there is a black bar the room can see.
		pad: { factor: 0, floor: 0 },
		// …and the chrome's palette, resolved HERE because this is the one place that
		// knows the letterbox. Baked into the document rather than painted after it
		// opens, so the caption crawl is never rendered against unset tokens.
		chromeDecls,
		// Echoed in the document's own unload beat, so the console can recognize its
		// goodbye when `e.source` no longer identifies it (see createStageController).
		token,
		// The web origins the reader allowed for this deck (trio follow-up 11).
		webOrigins,
	});
	last = { from, doc };
	return { doc, total, bg };
}
