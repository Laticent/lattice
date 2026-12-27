// Shared single-slide live renderer — the de-duplicated successor of
// landing-engine.ts (landing islands) AND live-render.js (layout specimens).
//
// WRAP, DON'T REINVENT. The marp render path lives in window.FeybonPlayground
// (the on-demand engine bundle, injected by load-engine.ts). This module only
// orchestrates the SAME calls both copies made — fetch theme css → PG.addThemes
// (via theme-fetch.ts) → PG.render → write an isolated `srcdoc` iframe + scale
// it to fill its host. Nothing here reimplements the engine; it touches
// window/fetch/DOM, so it stays OUTSIDE the React tree (DeckPreview.tsx wraps it
// for the React islands; specimen.js consumes the function form directly).
//
// SIBLINGS (kept divergent on purpose): src/playground/deck-preview.js is the
// MULTI-slide filmstrip superset (the Playground and the Studio). This module is
// the SINGLE-slide twin only.
//
// THE FONT FIX (carried from live-render, now landing gets it too): the engine's
// Google-Fonts @import is inert inside the srcdoc <style> (it lands after the
// frame CSS, and CSS ignores an @import that isn't first), so the iframe loads
// none of its own webfonts and would render only the faces the parent docs page
// happens to load — never the sketch finish's Caveat/Shantell. We register the
// vendored faces ourselves (font-embed.js), lazily-imported + cached: font-embed
// pulls bundled .woff2 that Node can't load, so a static import would break this
// module in a Node/SSR context — the lazy import keeps construction Node-safe.

import { unclosedSectionAt } from '@laticent/ordito';
import type { CssUrl } from '@laticent/segno-languages/css';
import { isChunkLoadError } from '@/lib/chunk-load';
import { pluginLibrariesFor } from '@/lib/ensure-plugin-libraries';
import { analysisText } from '@/lib/payload-elision';
import { pluginsUsed } from '@/lib/plugin-use';
import { FACED_PLUGINS, hasPreparedSheet, PREPARED_PREVIEW_PALETTE, preparedThemeFor } from '@/lib/theme-font-urls.mjs';
import { paneLayoutsSig } from '@/playground/pane-sheet-sig.js';
import cssTokensLib from '../../../lib/core/css-tokens.js';
import { agentTag, frameAgentsUrl } from '../../../lib/core/frame-agents.mjs';
import { withoutAutoGlossary } from '../../../lib/core/glossary-auto.mjs';
import { readRecord } from '../../../lib/core/meta-door.mjs';
import { sanitizeStyleText } from '../../../lib/core/sanitize-style-text.mjs';
import { deckSizeOf, screenCanvas } from '../../../lib/core/screen-canvas.mjs';
import { slideEdgeK } from '../../../lib/core/slide-frame.mjs';
import { webPolicySig } from '../../../lib/core/subresource-csp.mjs';
import { deckContextKey, SWAP_IN_PLACE, swapKindForSlide } from '../../../lib/core/swap-kind.mjs';
import {
	alignmentFailure,
	classifyDivergence,
	deckSectionFor,
	normalizeSection,
	RESIDUAL_NEUTRALIZERS,
	sectionOpenCount,
	sectionSpansOf,
	sectionsOf,
	supplyablePosition,
} from '../../../lib/diagnostics/slice-equivalence-core.mjs';
import { themeChain } from '../../../lib/palette/chain.mjs';
import { THEME_EDGES } from '../../../lib/palette/edges.generated.mjs';
import { drawnLibraryPreload } from '../../../lib/plugins/drawn-library.mjs';
import { drawnFenceCount } from '../../../lib/plugins/drawn-probe.mjs';
import { pluginStyleUrls } from '../../../lib/plugins/plugin-assets.mjs';
import { pluginDataMissing } from '../lib/ensure-plugin-data';
import { liveMediaAttr } from '../lib/live-media-attr';
import { ensureEngine } from '../lib/load-engine';
import { renderMarkdown } from '../lib/render-engine';
import { hasRenderListeners, patchOverflow, type RenderStats, recordRenderSample } from '../lib/render-metrics';
import { samplesBaseFor } from '../lib/samples-base';
import { sanitizeSlideHtml } from '../lib/sanitize-slide-html.js';
import { writeSrcdoc } from '../lib/srcdoc-write.js';
import { createThemeFetcher } from '../lib/theme-fetch';
import { LAZY_LOAD_MS, withinMs } from '../lib/within-ms';
import { installCollageBridge } from '../playground/collage-host.js';
import { applyDebug } from '../playground/debug-overlay.js';
import { hasFidelityListeners, recordFidelity } from '../playground/fidelity-findings';
import { DEFAULT_H, DEFAULT_W, singleSlideFrame } from '../playground/frame-css.js';
import { PAGE_SCRIPT_NONCE } from '../playground/page-script-nonce.js';
import { previewCspMeta } from '../playground/preview-csp.js';
import { hashString, previewDiagramsAttr } from './deck-preview-attrs.js';

// One nonce per page load for every preview frame this module writes (see srcdoc()); shared
// with the Stage (page-script-nonce.js).
const PREVIEW_SCRIPT_NONCE = PAGE_SCRIPT_NONCE;

import { installVideoBridge } from '../playground/video-overlay.js';
import { hasVizScanListeners, recordVizScan, scanBlackFills } from '../playground/viz-findings';

const { rewriteCssUrls } = cssTokensLib;


// NO CDN CONSTANT HERE — deliberately. A hardcoded third-party bundle URL used to sit
// behind the Mermaid URL option as its default; see deck-preview.js's note for why it was
// removed, and test/unit/docs/no-cdn-runtime.test.js for the pin that keeps it out
// (that test bars the host names outright, so do not spell one out even in a comment).

// `window.FeybonPlayground` is declared once, canonically, in playground-global.d.ts.

// ── Drag-time observer gating (2026-07-02 resizable-panes decision §8) ──────
// Every live host gets a ResizeObserver that re-runs scaleFrame on any host
// resize. The single-slide preview scales via one cheap outer CSS transform, so
// the Studio lets it (and the shared host's positioning) track the divider LIVE
// through a drag — suspending it froze the `position:fixed` host at its pre-drag
// geometry and bled the slide over the neighbor pane (2026-07-19 post-ship fix).
// So `suspendScaleObservers(true)` is no longer called on drag; the Studio calls
// only `suspendScaleObservers(false)` at drag-END, which is now purely the
// authoritative "refit every live host once + prune unmounted hosts" pass (the
// `on=true` suspend branch is retired but kept inert for any future re-fit gate).
// Module-level so one gate covers every renderer instance on the page.
let scaleSuspended = false;
const scaleTargets = new Map<HTMLElement, () => void>();

// The author grid over every picture (the Studio's "Show callout grid", lib/transformers/picture-callouts.js). Module-
// level like the scale gate: one switch covers every live frame, and each fit brings a new document in line with it.
let calloutGridOn = false;
const gridFrames = new Set<HTMLIFrameElement>();
type GridWindow = Window & { __feybonCalloutGrid?: (on: boolean) => unknown };
function syncCalloutGrid(fr: HTMLIFrameElement): void {
	try {
		const root = fr.contentDocument?.documentElement;
		if (!root || root.hasAttribute('data-callout-grid') === calloutGridOn) return;
		(fr.contentWindow as GridWindow | null)?.__feybonCalloutGrid?.(calloutGridOn);
	} catch {
		/* a torn-down frame has no pictures to grid */
	}
}
export function setCalloutGrid(on: boolean): void {
	calloutGridOn = on;
	for (const fr of gridFrames) {
		if (fr.isConnected) syncCalloutGrid(fr);
		else gridFrames.delete(fr);
	}
}
/** Track a live frame for the grid switch, dropping frames that left the page (thumbnails, pooled frames). */
function trackGridFrame(fr: HTMLIFrameElement): void {
	for (const old of gridFrames) if (!old.isConnected) gridFrames.delete(old);
	gridFrames.add(fr);
}
export function suspendScaleObservers(on: boolean): void {
	scaleSuspended = on;
	if (on) return;
	for (const [host, refit] of scaleTargets) {
		// Prune unmounted hosts on resume: the module-level Map would otherwise
		// root every detached preview subtree forever (Studio's mobile pane
		// swaps, Compose↔Foundry) and refit dead iframes each resume.
		if (host.isConnected) refit();
		else scaleTargets.delete(host);
	}
}

/** `html` with the place classes the engine stamps on each slide's open tag (lib/engine/positional.js) taken out. */
function withoutPlaceClasses(html: string): string {
	if (!html.includes('feybon-pos-')) return html;
	const keep = (_m: string, list: string) => {
		const rest = list.split(/\s+/).filter((c) => c && !c.startsWith('feybon-pos-'));
		return rest.length ? ` class="${rest.join(' ')}"` : '';
	};
	return html.replace(/<section\b[^>]*>/g, (tag) => tag.replace(/\sclass="([^"]*)"/, keep));
}

/** Opens the frame's author `<style>` when the deck sets a front-matter `style:`, ahead of the Studio's own saved CSS
 *  (renderInto's `authorCss`; engineering/decisions/2026-12-22-positional-css.md §3b). */
const DECK_STYLE_MARK = '/* front-matter style */\n';

export type Geom = { width: number; height: number };
// The web-image kernel, loaded on the first render rather than with the Studio's eager bundle
// (the route budget counts every eager byte). A render is async already, so it waits here once.
type RemoteRef = typeof import('../../../lib/core/remote-ref.js');
let remoteRefLoad: Promise<RemoteRef> | null = null;
function loadRemoteRef(): Promise<RemoteRef> {
	remoteRefLoad ??= import('../../../lib/core/remote-ref.js').then((m) => ((m as unknown as { default?: RemoteRef }).default ?? m) as RemoteRef);
	return remoteRefLoad;
}
// Start the fetch when this module loads, so the first render does not stop to fetch it. Waiting here put a network
// round trip and a yield between the engine's output and the frame, and the Studio's other startup work moved into that
// gap (bisected to #2387; the first slide on a throttled phone profile went from 6.50 s to 6.15 s, median of 5).
if (typeof window !== 'undefined') void loadRemoteRef();

// Adaptive image sizes, known before a slide paints: lazily loaded, off the Studio's eager
// bundle (docs/route-budget.json). See ./image-size-memo.ts.
let imageMemoLoad: Promise<typeof import('../lib/image-size-memo')> | null = null;
const loadImageMemo = () => (imageMemoLoad ??= import('../lib/image-size-memo'));
// Preview-sized copies of the deck's photos (../lib/preview-image-scale.ts), lazily loaded for the same
// reason. Each copy's size is handed to the memo above as it lands, so its section stamps final.
let imageScaleLoad: Promise<typeof import('../lib/preview-image-scale')> | null = null;
const loadImageScale = () =>
	(imageScaleLoad ??= Promise.all([import('../lib/preview-image-scale'), loadImageMemo()]).then(([scale, memo]) => {
		scale.onCopySized(memo.rememberSize);
		return scale;
	}));

export type RenderStatus = {
	ok: boolean;
	slides: number;
	error: string | null;
	/** The failure was a module that never arrived (`isChunkLoadError`): a chart kernel or engine chunk. */
	chunkLoad?: boolean;
	/** Which regime drew this render: 'patch' swapped only the `.feybon` body (cheap,
	 * ~2ms); 'restyle' swapped the resident theme `<style>` in place + the body (a
	 * theme/mode/palette change with no srcdoc rewrite — no new iframe realm minted, the
	 * fix for the theme-toggle realm-churn leak); 'write' rebuilt the whole srcdoc (a full
	 * iframe reparse + a fresh realm, tens–hundreds of ms). Lets a scheduling caller
	 * (DeckPreview's frame loop) render a patch/restyle instantly but coalesce a heavy
	 * write. Absent on a failed render. */
	writePath?: 'patch' | 'restyle' | 'write';
	/** The web images this render left out (trio follow-up 11): each became a placeholder, or is
	 *  a `url()`/diagram reference the frame's policy refuses. Empty when the reader allowed every
	 *  origin the slide uses. A host shows its "load them?" switch from the deck-wide count
	 *  (`docs/src/components/studio/web-images.ts`), not from this one slide. */
	webImagesBlocked?: number;
	/** Set when the shown slide SPLIT (portrait/square): which page of its run the frame holds
	 *  (0-based `index` of `count`), and that page's number as the PDF prints it (`2.3`). */
	page?: { index: number; count: number; label: string };
	/** Whether this render's box can split at all (portrait/square/strip, not wide), for a render
	 *  that ran the caret-following split. A host waits on a slide it just entered only then. */
	canSplit?: boolean;
};

export type SingleSlideOptions = {
	/** Show each background photo through a preview-sized copy (../lib/preview-image-scale.ts). ONLY a
	 *  host that re-renders on `feybon:preview-images-ready` may opt in (DeckPreview does): a photo
	 *  whose copy is still being made renders with no `url()` at all, and a host that never hears
	 *  the copy land would keep the Underpainting until its next edit. Absent, photos load as-is. */
	scaleImages?: boolean;
	/** Web origins the reader allowed this deck's images to load from (trio follow-up 11), for
	 *  the EXPORT renders that take these options (`buildDeckRender`). The live renderer takes its
	 *  own per-render list (`renderInto` `opts.webOrigins`) and ignores this one. */
	webOrigins?: string[];
	/** Base URL the theme CSS is fetched from (`<themeBase><name>.css`). */
	themeBase: string;
	/** URL of the runtime bundle injected into each slide iframe. */
	runtimeUrl: string;
	/**
	 * On-demand engine bundle URL. When present, whenReady() triggers the inject
	 * (load-engine.ts) on first need; absent → whenReady() falls back to a poll
	 * (tests, or a legacy eager tag already on the page).
	 */
	engineUrl?: string;
	// NO MERMAID URL. The diagram library is the Mermaid plugin's declared payload, and the
	// runtime's plugin host loads it from beside `runtimeUrl` when a slide holds a fence
	// (lib/plugins/host-browser.mjs `ensureLibrary`) — so no host threads its address, and a
	// frame that gains its first diagram by a patch still draws it.
	/**
	 * URL of the dagre layout engine (`<assetBase>feybon-dagre.js`, staged by
	 * sync-playground-assets) injected into a slide that carries a drawn state chart.
	 *
	 * **Absent → a state chart that BRANCHES falls back to the numbered column.** Not a
	 * blank diagram and not an error — a different layout, which is why the runtime says
	 * so on the console. Same removed-CDN-fallback reasoning as deck-preview.js's CDN note. dagre used
	 * to be inlined into the runtime bundle; that cost every reader of every deck 25.9 KiB
	 * gzipped for an engine only a branching machine uses.
	 */
	dagreUrl?: string;
	/**
	 * This host renders a SPECIMEN — a catalog sample the author did not write and cannot
	 * edit, shown so they can pick one (the add-slide gallery's tiles and its looks panel).
	 * Stamps `data-feybon-specimen` on the frame's root element, which the runtime reads to
	 * route its overflow/legibility watcher to the `off` level: the marks are unreadable at
	 * ~260px, they describe content the author is not responsible for, and the watcher's
	 * probe pass forces layout once per frame across the whole grid. See
	 * `isSpecimenDocument()` in lib/runtime/index.js for the full reasoning — including why
	 * `off` is the right lever rather than a bypass, and what the saving is NOT (it does not
	 * remove an observer; the shared one belongs to the geometry pass).
	 *
	 * NOT "is this a thumbnail". A thumbnail of the AUTHOR'S OWN slide — Present's slide
	 * overview, Reshape's variant tiles — must keep its watcher, because a clipped slide is
	 * exactly what the author is scanning that grid for. Setting this from `SlideThumbFace`
	 * unconditionally silenced those too, which was a measured regression (HARD RULE #18).
	 * Full-size previews (the Studio's own, the landing islands, a layout specimen page)
	 * omit it as well, which `e2e/reader-alarms.spec.ts` controls for.
	 */
	specimen?: boolean;
	/**
	 * This host is WATCHED, not read: a tile in the Studio's preview pool, or Present's delivered slide
	 * and next-slide tile. Stamps `data-feybon-chromeless` on the frame's root element, and the runtime
	 * draws no reader chrome into it: a code block's copy buttons are untappable there, and on a
	 * projected slide they are clutter (lib/core/code-copy.mjs). It does NOT touch the overflow
	 * watcher; that is `specimen`.
	 */
	chromeless?: boolean;
	/**
	 * This host is the preview an author TYPES into (the Studio's editing preview). Stamps
	 * `data-feybon-live-layout` on the frame's root element, and the flowchart pass then lays
	 * a chart out in a worker when it redraws one it has drawn before, keeping the old drawing
	 * up meanwhile, so a keystroke never waits on a layout. The first draw stays synchronous,
	 * and no other host sets this: an export must never capture a drawing still in flight.
	 */
	liveLayout?: boolean;
	/**
	 * BUILD-TIME ONLY: called with the parts of every full write, just before the frame's document is
	 * built from them. `docs/scripts/bake-studio-newcomer.mjs` sets it to capture the Studio newcomer's
	 * first write; no page sets it. See `adoptBake` and engineering/decisions/2026-11-08-studio-newcomer-bake.md.
	 */
	captureWrite?: (parts: BakedWrite) => void;
};

/** The inputs of one full write: everything `srcdoc()` builds the frame's document from. No nonce, no
 *  blob URL and no origin: the renderer that adopts it stamps its own when it builds the document. */
export type BakedWrite = { html: string; css: string; mode: 'light' | 'dark'; drawn: boolean; geom: Geom; extraCss: string };

/**
 * A build-time first write for one deck, and the host state the renderer keeps after making it
 * (`docs/scripts/bake-studio-newcomer.mjs`). `adoptBake` writes it before the engine has loaded; the
 * first real render then finds the frame already holding its document and patches it in place.
 */
export type NewcomerBake = {
	v: 1;
	/** Length and hash of the whole markdown the bake rendered, and the slide it showed. */
	src: string;
	slideIndex: number;
	palette: string;
	/** The renderer flags that shape the document's root element and runtime: they must match. */
	flags: string;
	runtimeUrl: string;
	/** Present when `write.css` was left out because it is the build-composed preview sheet under this theme base
	 *  (preview-sheet.ts), followed by `tail` (the dark twin's one rule). `takeNewcomerBake` fills it back in. */
	sheet?: { themeBase: string; tail?: string };
	write: BakedWrite;
	host: { frameSig: string; restyleSig: string; frameCss: { extraCss: string; themeCss: string }; shownSlide: { index: number; key: string | null } };
};

/**
 * How long a render waits for a document still loading in the frame (an adopted bake, or an earlier render's full
 * write) before it writes its own over it. The SAME budget as the reveal poll (300 ticks of 100 ms), which releases
 * every waiter when it stops: the document never painted, its host left the page, or the renderer was disposed. A
 * shorter bound cost time: measured with Chrome's CPU throttled 20x on a first visit, the 1.2 MB sheet parsed for more
 * than 4 s, a 4 s bound gave up on it and wrote a second document, and the parse started over (the slide 8.7 to 8.8 s
 * after the first write). Waiting: one write and 6.2 to 7.8 s; main, which writes three or four times: 7.7 to 8.3 s
 * (engineering/decisions/2026-11-08-studio-newcomer-bake.md §7). A document still parsing is always closer to showing
 * the slide than a fresh write of the same one.
 */
const DOC_LOAD_WAIT_MS = 30_000;

/** The source key a bake is matched on: length and hash, the same pair the sheet cache keys on. */
export function bakeSourceKey(markdown: string): string {
	return `${markdown.length}:${hashString(markdown)}`;
}

/**
 * `text` with every `<!-- … -->` cut out, an unclosed one to the end. A scan, not a regex replace: a one-pass
 * `replace(/<!--[\s\S]*?-->/g, '')` can splice a new `<!--` together from the pieces it leaves (CodeQL
 * js/incomplete-multi-character-sanitization). Only the agenda probe below uses it, and only to test for a list line.
 */
function withoutComments(text: string): string {
	let out = '';
	let at = 0;
	for (;;) {
		const open = text.indexOf('<!--', at);
		if (open === -1) return out + text.slice(at);
		out += text.slice(at, open);
		const close = text.indexOf('-->', open + 4);
		if (close === -1) return out;
		at = close + 3;
	}
}

/** Resolve `<html data-palette/-mode>` → the palette + mode to render with. */
export function currentPaletteMode(paletteOverride?: string): { palette: string; mode: 'light' | 'dark' } {
	const root = document.documentElement;
	return {
		palette: paletteOverride || root.getAttribute('data-palette') || 'cuoio',
		mode: root.getAttribute('data-mode') === 'dark' ? 'dark' : 'light',
	};
}

// Host carries its resolved slide box so scaleFrame divides by the right width
// (a `size: 4K` deck pins a 3840×2160 box, not the HD default). It also carries
// the debounce's coalesce count for the NEXT render (set by DeckPreview), which
// renderInto consumes synchronously at render start — binding the count to THIS
// render's sample instead of a shared module global that an overlapping render
// could steal. And the render SIGNATURE of everything baked into its live srcdoc
// OUTSIDE the <section> (theme, mode, geom, mermaid, extra/author CSS) — an
// unchanged sig means the next render can PATCH the section in place; plus a
// pending-load flag so a same-sig render can't patch an outgoing (still-loading)
// full-write document.
type LiveHost = HTMLElement & { __feybonGeom?: Geom; __feybonCoalesce?: number; __feybonFrameSig?: string; __feybonFrameCss?: { extraCss: string; themeCss: string }; __feybonRestyleSig?: string; __feybonShownSlide?: { index: number; key: string | null }; __feybonShownGen?: number; __feybonPendingLoad?: boolean; __feybonRenderGen?: number; __feybonOwnerGen?: number; __feybonRevealPoll?: ReturnType<typeof setInterval>; __feybonFontWake?: Promise<void>; __feybonDocLoad?: Promise<void>; __feybonDocSettle?: () => void; __feybonScreenCanvas?: { deckSize: string; canvas: 'hd' | null; rerender: () => void; pending?: boolean }; __feybonCanvasCall?: number; __feybonWriteGen?: number; __feybonStaleRewrites?: number };

/** lib/core/sizes.js `withSize`, loaded only when a 4K deck is first shown small (see THE SCREEN CANVAS in renderInto). */
let withSizeCore: ((source: string, name: string) => string) | null = null;
let withSizeLoad: Promise<void> | null = null;
function loadWithSize(): Promise<void> {
	withSizeLoad ??= import('../../../lib/core/sizes.js').then((m) => {
		const fn = ((m as { default?: { withSize?: unknown } }).default ?? (m as { withSize?: unknown })).withSize;
		// A module without the function must fail the load, not resolve it: a resolved load with no `withSize` would send
		// every 4K render back into the wait it just left, forever.
		if (typeof fn !== 'function') throw new Error('lib/core/sizes.js has no withSize');
		withSizeCore = fn as (source: string, name: string) => string;
	}).catch((err) => {
		// A failed chunk fetch must not pin the failure: the next 4K render tries again.
		withSizeLoad = null;
		throw err;
	});
	return withSizeLoad;
}
// "Has the live iframe actually painted a slide yet?" — true once its document holds a
// rendered `.feybon`. scaleFrame reveals the frame only when this is true, so it never
// unhides the pre-load `about:blank` white document (no `.feybon`) — the white-flash
// gate — WITHOUT depending on the `onload` event, which iOS Safari fires unreliably for
// srcdoc (the on-device stuck-hidden blank). Best-effort: a cross-doc read can't actually
// throw for a same-origin srcdoc, but guard anyway for teardown races.
/**
 * Build a frame's document; if building throws, put the not-yet-inserted frame into `host` before rethrowing. The live
 * frame is written before it enters the page (lib/srcdoc-write.js), so without this a throw would leave `host` empty and the
 * next render would mount a second frame and a second ResizeObserver.
 */
function docOrMount(fr: HTMLIFrameElement, host: HTMLElement, build: () => string): string {
	try {
		return build();
	} catch (e) {
		if (!fr.parentNode) frameSlot(host).appendChild(fr);
		throw e;
	}
}

/**
 * The display-sized box the live frame sits in, and the thing that FADES. The frame itself never animates: an opacity
 * animation on the iframe makes WebKit give it a compositing layer sized by the frame's own box, and the frame's box is
 * the slide's (3840x2160 for a 4K deck) shrunk by a transform, so on an iPhone at 3x one fade cost a 4K buffer (about
 * 300 MB) and Present reloaded the tab (2026-11-20; engineering/gotchas/memory-profiling.md). The slot is the host's own
 * size, so its fade costs a display-sized layer. The frame keeps `opacity` as its revealed flag (0 hidden, 1 shown), set
 * in one step, which DeckPreview and the reveal gate read.
 */
function frameSlot(host: HTMLElement): HTMLElement {
	const h = host as HTMLElement & { __feybonFrameSlot?: HTMLElement };
	let slot = h.__feybonFrameSlot;
	if (slot && slot.parentNode === host) return slot;
	slot = host.ownerDocument.createElement('span');
	slot.className = 'fey-frame-slot';
	slot.style.cssText = 'position:absolute;inset:0;display:block;overflow:hidden;';
	host.appendChild(slot);
	h.__feybonFrameSlot = slot;
	return slot;
}

/** Fade the frame's slot in over the reveal ease. A no-op where the frame has no slot or Web Animations are missing. */
function fadeInSlot(fr: HTMLIFrameElement): void {
	const slot = fr.parentElement;
	if (!slot || slot.className !== 'fey-frame-slot' || typeof slot.animate !== 'function') return;
	slot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
}

function frameHasPainted(fr: HTMLIFrameElement): boolean {
	try {
		return !!fr.contentDocument?.querySelector('.feybon');
	} catch {
		return false;
	}
}

/**
 * WHICH WRITE A DOCUMENT CAME FROM. Each full write stamps its number on the document's <html> (`stampWrite`), and the
 * load side reads it back from the document the frame actually committed (`writtenBy`, NaN for one no write stamped,
 * such as `about:blank`; an adopted bake is stamped from the same counter). WebKit, under load, can commit an EARLIER srcdoc navigation and drop the newer one
 * assigned while it was still loading: the frame's `srcdoc` attribute held the new deck while its document showed the
 * previous one, and nothing rendered again, so the preview kept a stale slide for good (draw-frame-preview.spec.ts:119,
 * 2026-12-06: about 1 run in 30 on webkit-tablet under heavy load). A document with an older number is that stale
 * commit, and the load side writes the newest document again instead of revealing it.
 */
function stampWrite(doc: string, gen: number): string {
	// Last on the <html> tag, so every flag the document builder puts first keeps its place.
	return doc.replace('><head>', ` data-feybon-write="${gen}"><head>`);
}

function writtenBy(fr: HTMLIFrameElement): number {
	try {
		return Number(fr.contentDocument?.documentElement?.getAttribute('data-feybon-write') ?? Number.NaN);
	} catch {
		return Number.NaN;
	}
}

/** How many times one write re-sends its document over a stale commit before it leaves the frame as it is. */
const STALE_REWRITES = 3;

// Replace ONLY the live document's `.feybon` contents with a new (already
// sanitized) slide — the resident theme <style> + runtime <script> stay parsed and
// executed, so the runtime's body observer re-processes the swapped section for
// free. Returns false if the live document is gone (caller falls back to a full
// srcdoc write). The single-slide twin of deck-preview.js's patchSections.
function patchSlideBody(fr: HTMLIFrameElement, safeHtml: string, inPlace: boolean): boolean {
	const doc = fr.contentDocument;
	const feybon = doc?.querySelector('.feybon');
	if (!doc || !feybon) return false;
	const holder = doc.createElement('div');
	holder.innerHTML = safeHtml;
	const fresh = holder.querySelector('.feybon');
	// SAY WHICH SLIDE THIS IS, BEFORE THE WRITE. The runtime holds a rendered diagram on
	// screen while an edited fence re-renders, and that is only correct when the arriving
	// fence is the SAME fence. From inside the frame the two cases are indistinguishable —
	// this path replaces the whole `.feybon` body in one mutation, so an edit and a
	// navigation to another slide produce identical MutationRecords (same node count, same
	// fence count, same scope key). Only the caller knows which happened, so the caller says
	// so. Stamped BEFORE the write, because the runtime reads it from the observer callback
	// that write triggers. See adoptOutgoingDiagrams in lib/runtime/index.js.
	feybon.setAttribute('data-feybon-swap', inPlace ? 'in-place' : 'reflow');
	// CARRY THE MARKER LEVEL ACROSS THE SWAP, and this is not bookkeeping — it is the one
	// thing a patch cannot get from the runtime.
	//
	// The runtime stamps `data-feybon-overflow-marker` at boot and then keeps it current from
	// its own observer. At `off` — the level a SPECIMEN resolves to — it deliberately installs
	// nothing: "no probe, no observer, no resize handler" (lib/runtime/index.js). So an `off`
	// document has no one left to stamp a section that arrives later, and a patched-in slide
	// comes up with the attribute ABSENT. The attribute is what `base.modifiers.css` keys its
	// suppression on, so an absent one means an overflowing catalog tile paints the loud author
	// ring — the exact chrome the specimen flag exists to remove, on a sample the author did not
	// write and cannot fix.
	//
	// It only became reachable when the add-slide gallery started POOLING its frames: before
	// that a tile was rebuilt rather than patched, so every `off` document was freshly booted.
	// Measured on the pooled gallery: 6 of 10 frames carried no marker attribute after a scroll,
	// and it never recovered. Levels that DO install an observer (`author`, the Studio's own
	// preview) re-stamp themselves and are unaffected either way — carrying the value across is
	// the same value they would write back, so this costs them nothing.
	//
	// READ IT OFF THE OUTGOING SLIDE, because that is the only place it still exists. The
	// runtime resolves the level from an export-settings block it CONSUMES at boot
	// (`readExportSettings` removes the block it reads), so nothing in the document can
	// re-derive it — but the section the runtime stamped is right here, one statement before we
	// overwrite it. Hence the read is BEFORE the write and the stamp is after.
	//
	// AND STAMP THE ARTICLE'S OWN CHILDREN, not `section[data-feybon-slide]`. That attribute is
	// written by the RUNTIME (`applyFormDefaultToDom`, lib/runtime/index.js), not by the engine —
	// so the sections arriving in `safeHtml` do not carry it yet, and a selector keyed on it
	// matches NOTHING at patch time. Measured on the pooled gallery with the selector in place:
	// `matched=0` on all six patched frames, while the same documents read
	// `section[data-feybon-slide]` a second later once the runtime's pass had run. A slide is a
	// top-level `<section>` of the `.feybon` article, which is true the instant the write lands.
	const level =
		[...feybon.children]
			.find((el) => el.tagName === 'SECTION' && el.hasAttribute('data-feybon-overflow-marker'))
			?.getAttribute('data-feybon-overflow-marker') ??
		// Fallback for the one case the read cannot cover: an outgoing slide that carries no
		// stamp at all. A SPECIMEN document resolves to `off` by construction
		// (`isSpecimenDocument` in lib/runtime/index.js routes it there), so the flag on <html>
		// answers it without guessing. Any other document is left alone — it has a watcher.
		(doc.documentElement.hasAttribute('data-feybon-specimen') ? 'off' : null);
	// MOVE THE PARSED NODES; NEVER SERIALIZE AND PARSE AGAIN. `safeHtml` is the string DOMPurify
	// returned, and the holder's parse above is the one parse of that string. Writing
	// `(fresh || holder).innerHTML` back into `feybon.innerHTML` serialized the holder's tree and parsed
	// the text once more, in a same-origin frame: one more round trip of the parse-serialize-parse kind
	// that mutation XSS lives in (#1993). `replaceChildren` keeps the tree the holder's parse built, in
	// one mutation, so the runtime's observer still sees a single swap.
	feybon.replaceChildren(...(fresh || holder).childNodes);
	if (level) {
		for (const s of feybon.children) {
			if (s.tagName === 'SECTION') s.setAttribute('data-feybon-overflow-marker', level);
		}
	}
	return true;
}

// ── Deck-context render: keep ONE section of a whole-deck render ─────────────
// Keep only section `index` of a rendered deck, preserving the `<article class="feybon">`
// wrapper and any trailing chrome (the engine emits a `<script>`/`<style>` tail on some
// decks), and dropping every other section.
//
// WHY a whole-deck render is rendered at all when one slide is shown: the engine numbers a
// slide by its ORDINAL POSITION among the sections of the document it parses
// (`feybon_directives_apply` in lib/engine/slides.js — `pageNumber += 1` per section, then
// `data-feybon-pagination-total` = the final count). There is no offset to hand it; the
// count IS the position. So a caller that slices one slide out and renders it ALONE gets
// "1 of 1" — which is exactly what every Studio preview showed, on every slide. Rendering
// the deck and DISPLAYING one section is the only way to get a true number without teaching
// the engine a second numbering mode.
//
// The kept section carries the engine-stamped `data-feybon-pagination` / `-total` (read by
// the `section[data-feybon-pagination]::after` pseudo in lib/engine/css.js), the visible
// `<span class="fey-pagination">` the footer dock uses, AND its positional `id` — all
// computed against the real deck.
//
// COST: one whole-deck engine parse per render instead of one slide's. That is the same
// bargain `playground-engine.ts` already makes for the filmstrip (it renders the full source
// on every edit, with typing INP green), and it leaves the DOMINANT preview cost untouched:
// the srcdoc still carries ONE section, so the 563KB CSS parse + runtime execution inside the
// frame — which is where the milliseconds actually are — is unchanged. See
// engineering/decisions/2026-07-11-preview-performance-diagnosis.md.
//
// ALIGNMENT IS NOT FREE — and getting it wrong shows the WRONG SLIDE. `index` is an index
// into the CALLER's authored-slide list (the Studio's `splitSlides`), while this function
// indexes the ENGINE's sections. Those counts diverge for real, committed decks, and when they
// do an index-based lookup silently paints a slide the author did not select — strictly worse
// than the wrong page number this whole path exists to fix. Two confirmed causes:
//   · a 1→N EXPANSION — `split: headings` divides one chunk at every heading
//     (`examples/split-headings.md`: 1 → 7). `_focusSteps` was the other until 2026-11-09, when
//     it stopped cloning one slide per step (engineering/decisions/2026-11-09-steps-as-a-behavior.md);
//   · SPLITTER DISAGREEMENT — RETIRED as a cause (2026-08-05, #1271). It used to be the second
//     half of this list: the engine's `splitOnHr` breaks on ANY markdown-it `hr` (`***`, `___`,
//     `- - -`, `--- `, `----`, an indented `---`) while the Studio matched only a bare
//     `/\n-{3,}\n/`, so six forms split for the engine and not for the caller. The Studio now
//     derives boundaries from the engine's own rule (`lib/core/slide-boundaries.mjs`), so the
//     counts agree on every one of them. The 1→N expansion above is the cause that REMAINS, and
//     the guard below is still load-bearing for it.
// So the caller passes the count it believes (`slideCount`) and narrowing happens ONLY when the
// engine agrees. On disagreement `narrowToSlide` returns null and the caller re-renders the one
// slide alone — the pre-deck-context behavior: the RIGHT slide with a "1 of 1" number. Right
// slide always; true number only when it is provably true. This mirrors the guard the same
// feature family already uses — `PresentOverlay.tsx` drops its narration projection wholesale
// when "the render's section count doesn't match the slide count".
//
// ONE COPY OF THE INVARIANT, and one walker under it. This function used to spell the alignment
// checks out inline while `alignmentFailure` (lib/diagnostics) spelled the same three out again for
// the fidelity overlay's compare — and the copies diverged within four days of being written: this
// one let a MISSING `slideCount` through and narrowed on the index alone, which is precisely the
// `split: headings` case that shows the wrong slide. Every production caller
// (StudioShell, PresentOverlay, SlideOverview→slide-thumb) passes the count; only tests omitted it,
// so the permissive branch protected nothing and hid a hole. Both now call `alignmentFailure`, and
// no count means no narrowing.
//
// The walker moved with it, and had to: the guard is "the walker mis-paired", so checking it
// against a list produced by a DIFFERENT walker guards nothing. `sectionsOf` / `sectionSpansOf`
// (the same list `alignmentFailure` is handed by the compare closure) are the engine's own
// depth-aware walker, `splitSections` (docs/src/lib/ordito/sections.ts), and so is the filmstrip's
// `splitSections` (preview-virtual.js): one walk everywhere (HARD RULE #1). It reads a section tag
// in a comment, in rawtext or in an attribute value as text, and pairs a nested section with its
// own close. A nested or never-closed section still makes the open count disagree with the walk,
// so this path still detects and degrades: fail
// CLOSED on any disagreement or unusable index. `null` means "cannot prove which section is slide
// `index`", and the caller falls back rather than guessing. Never return the whole deck — stacking
// every section into a frame whose CSS and scale transform assume exactly one is both visibly
// broken and (on a 117-slide deck) hundreds of KB of wasted HTML.
//
// THE AUTO-GLOSSARY IS NOT A MISALIGNMENT. `glossary: auto` appends its section(s) AFTER the
// authored ones (lib/core/glossary-auto.mjs; one per glossary page), so section k is still slide k
// for every slide the caller counts. Compared raw, N+g sections against N slides failed the guard, every slide fell
// back to rendering alone, and a lone slide numbers itself 1: the Studio preview numbered a
// glossary deck's slides wrong while the PDF, which renders the whole deck, numbered them right.
// So the alignment is judged on the authored sections (`withoutAutoGlossary`, the kernel the
// narrators and the CLI share), while every section, the glossary's included, is still walked
// below so the frame keeps exactly the shown one.
function narrowToSlide(html: string, index: number, slideCount?: number, deck = ''): string | null {
	const spans: [number, number][] = sectionSpansOf(html);
	const authored: [number, number][] = typeof slideCount === 'number' ? withoutAutoGlossary(spans, slideCount, deck) : spans;
	const sections: string[] = authored.map(([s, e]) => html.slice(s, e));
	if (alignmentFailure(html, sections, slideCount, index)) return null;
	// `spans`, not `sections`: a one-slide deck with a glossary still has a second section to drop.
	if (spans.length < 2) return html;
	let out = '';
	let pos = 0;
	// Walk by OFFSET, not by searching for the section string: `indexOf` found a byte-identical
	// copy of a later section inside a comment before the real one, and kept two live sections.
	for (let i = 0; i < spans.length; i++) {
		const [at, end] = spans[i];
		out += html.slice(pos, at); // inter-section text: the wrapper open tag, newlines
		if (i === index) out += html.slice(at, end);
		pos = end;
	}
	return out + html.slice(pos);
}

/** Each slide RECORD in the text (`<!-- @meta{divider} -->`, `<!-- {…} -->`), read through the shared door: its
 *  class words (`readRecord` folds `layout`, `variant`, `universal` and `modifiers` into `class`) and whether it carries.
 *  Raw on purpose, like the `_class` probes below: a record in code or prose still counts, which costs one whole-deck
 *  render, and a miss would preview a wrong slide. But only the CLASS is read: a footer, a note or an alt text that says
 *  "proof", "carry" or "agenda" is prose (a footer saying "A proof chain" sent the math gallery's preview to the
 *  whole-deck route and typeset all of its math).
 *
 *  It starts only at a record OPENER (`<!--` then `{` or `@meta{`). Pairing every `<!--` with the next `-->` let an
 *  unclosed `<!--` in inline code or a fence swallow the record after it, and the preview lost a `carry` the engine
 *  applies (the checker on #3433). */
function slideRecords(text: string): Array<{ words: Set<string>; carry: boolean }> {
	const out: Array<{ words: Set<string>; carry: boolean }> = [];
	// `@meta{` only: the engine reads nothing from the retired bare `{…}` record (record note §15, D5 amended).
	const opener = /<!--(?=\s*@meta\{)/g;
	for (let m = opener.exec(text); m; m = opener.exec(text)) {
		const end = text.indexOf('-->', m.index + 4);
		if (end < 0) break;
		const rec = readRecord(text.slice(m.index + 4, end));
		if (rec?.ok) out.push({ words: new Set(String(rec.d.class ?? '').split(/\s+/).filter(Boolean)), carry: !!rec.carry });
	}
	return out;
}

/** A class word in a slide record, the record arm beside each `_class` probe below. */
function recordHasWord(text: string, word: string): boolean {
	return slideRecords(text).some((r) => r.words.has(word));
}

// ── Does this deck need a whole-deck render at all? ──────────────────────────
// The deck-context render exists to get three things right, and EVERY ONE of them requires the
// deck to actually carry deck-scoped state:
//   · the page NUMBER — on by default since 2026-10-20 and decided per slide by its classes and its layout's
//     manifest (lib/core/pagination.js), all of which the slice carries, so it needs no deck context;
//   · inherited RUNNING-GLOBAL directives — a bare `<!-- class: … -->` mid-deck (`header` and `footer` set only
//     their own slide, audit §11r, and a `paginate` comment changes nothing, so the probe below over-triggers on
//     them, the cheap direction). The Studio's own
//     header/footer controls write FRONT MATTER, which the caller already prepends to the slice, so
//     this is reachable only by hand-authoring directive comments;
//   · the deck-scoped PROGRESS RAIL and watermark glyph — both derived from divider slides, and both
//     no-ops in a deck with no dividers.
//
// Rendering the whole deck unconditionally therefore taxes the UNIVERSAL case to buy correctness in
// the OPT-IN case: a plain 40-slide prose deck with pagination off — the product's default shape —
// paid 20.2ms per keystroke instead of 9.0ms to compute a number it will never display.
//
// So decide first, from the source, which document the engine should get. This is deliberately NOT
// the thing `2026-07-15-incremental-per-slide-render-cache.md`'s trio rejected: it re-derives no
// engine semantics, synthesizes no directive prelude, re-stamps no number. It only picks the input.
// The engine stays the single owner of the page number (HARD RULE #1).
//
// It FAILS OPEN — anything it is unsure about returns true — so a wrong answer costs latency, never
// correctness. Cost is a regex pass over the source, measured at 0.033ms across 117 slides.
// THE QUESTION THIS ASKS. Not "does this deck show page numbers" — that was the first
// framing and it is a PROXY, which is how the gate shipped blind to `split-panel proof`.
// Pagination is only one deck-derived fact, and it is the forgiving one: a page number
// nobody displays can be wrong invisibly. A categorical hue is displayed either way, so
// the same shortcut renders it wrong in plain sight.
//
// The question is: **does any slide render something whose value depends on OTHER slides?**
// Each entry below is one such fact, named, with the reason it cannot be derived from a
// lone slice. Adding a deck-derived feature means adding an entry — and the registry is
// exported so a test can assert every fact is actually probed, rather than trusting that
// whoever added the feature remembered this file.
//
// Bias is toward OVER-triggering, but do NOT read that as "false positives are free" — an
// earlier version of this comment said exactly that, citing "~39ms, memoized", and it is
// wrong on the path that hurts. The memo helps NAVIGATION (same deck, different slide); a
// KEYSTROKE misses it by construction, because the markdown changed — see the memo's own
// note below. On the typing path a false positive costs a full whole-deck parse per
// keystroke, measured at 46.3ms p50 on a 40-slide gallery deck (the decision doc's +345%).
//
// So: over-trigger where the fact is genuinely possible, and do not add a probe merely
// because it is cheap to write. Each entry widens a real latency cliff for every deck that
// matches it. A false negative renders wrong output, which is still worse — that is why the
// bias exists at all — but the trade is a trade, not a freebie.
//
// PER SLIDE, BY CONTRACT. `probes` and `test` must answer the same for the deck as the OR of their answers over its
// slide segments (`deckSegments` below), so a keystroke re-tests only the segment it changed. A fact that needs the
// whole deck says so in `deckTest`, which runs on the whole deck only once the slide half matched. The contract is
// enforced, not trusted: single-slide-render.deck-context-memo.test.ts checks every entry, per segment against whole
// deck, over every committed deck and a fuzzed one.
export const DECK_DERIVED_FACTS: ReadonlyArray<{
	fact: string;
	why: string;
	probes: RegExp[];
	/** For a fact no single regex can express. Checked after `probes`. Slide-local, like the probes. */
	test?: (deck: string) => boolean;
	/** The whole-deck half, run only on a deck whose slide half matched. */
	deckTest?: (deck: string) => boolean;
}> = [
	{
		// NOT pagination. The page number is `slide k of N` — positional metadata the caller
		// already holds, so it is SUPPLIED to the engine (`page` on the render opts) rather than
		// re-derived by parsing the deck. That is why `paginate` is no longer a trigger, and it
		// is the single biggest saving here: of 126 committed decks, 115 set pagination and 68
		// tripped this gate for that reason ALONE. Those now keep the cheap slice path AND print
		// a true number.
		//
		// What supplying a position DOES require is that the caller's slide indices mean the same
		// thing the engine's sections do. One plugin breaks that 1→N: `split: headings` starts a
		// new slide at every `##`, so "slide k" of the caller's list is not section k, and a
		// supplied position would number the WRONG slide — worse than the bug it fixes. Those
		// decks keep the whole-deck render, where the engine counts for itself and is right by
		// construction. (`_focusSteps` was the other until 2026-11-09, when it stopped copying the
		// slide: engineering/decisions/2026-11-09-steps-as-a-behavior.md.)
		fact: 'slide expander (1→N)',
		why: '`split: headings` turns one authored slide into several rendered ones, so the caller\'s slide index no longer identifies a section and a supplied position would number the wrong slide',
		probes: [
			/^\s*split\s*:\s*headings\b/m, // a new slide at every `##`
		],
	},
	{
		fact: 'running-global directive',
		why: 'a record that carries (`<!-- @meta{class=dark, carry} -->`) applies to its slide AND every one after, so a slice loses what it inherited',
		// Since the cut (record note §15) only a record carries: an old running-global comment (`<!-- class: dark -->`) sets
		// nothing, so it no longer buys the whole-deck render.
		probes: [],
		test: (deck) => slideRecords(deck).some((r) => r.carry),
	},

	{
		// The section number is SUPPLIED (deckSectionFor), so an ordinary divider deck keeps the
		// cheap slice path — that is this change's whole point. This entry catches only the case
		// where the count cannot be trusted: a deck where a `_class: divider` appears inside code,
		// so the raw and code-stripped readings disagree.
		//
		// It exists because supplying INVERTS the gate's failure direction. As a probe, matching a
		// divider mentioned in prose cost a wasted parse and produced correct output. As a counter
		// the same match paints an extra dot and bumps the watermark glyph — wrong output. When the
		// reading is ambiguous we pay the parse and let the engine count for itself, which is right
		// by construction.
		fact: 'ambiguous divider count',
		why: 'a `_class: divider` inside code makes the raw and code-stripped counts disagree, so a supplied section could paint the wrong rail',
		probes: [],
		// The mention is the slide half; the count, a whole-deck answer kept per slide by its own memo
		// (slice-equivalence-core.mjs, the slide memo), is the deck half.
		test: (deck) => recordHasWord(deck, 'divider') || /<!--[^>]*\b_?class\s*:[^>]*\bdivider\b/.test(deck),
		deckTest: (deck) => deckSectionFor(deck, 0) === undefined,
	},
	{
		// An agenda with a heading and no list fills itself from EVERY divider in the deck, and a
		// reprise gains `progress-k` from its place among them (lib/core/agenda-autofill.js); a slice
		// sees neither. The test is a superset on purpose: a deck it wrongly matches pays one
		// whole-deck render, while a deck it missed would preview an empty agenda.
		fact: 'auto-filled agenda',
		why: 'an agenda slide with no list is filled from the dividers across the whole deck, which a slice cannot see',
		probes: [],
		// The list test runs on the chunk with fenced code and comments taken out, so a `- ` line in a speaker note or a
		// code sample does not read as the agenda's list (it did, and the preview showed an empty agenda).
		test: (deck) =>
			deck.split(/^\s*---\s*$/m).some((chunk) => {
				if (!/<!--\s*_?class\s*:[^>]*\bagenda\b/.test(chunk) && !recordHasWord(chunk, 'agenda')) return false;
				const prose = withoutComments(chunk.replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[^\n]*$/gm, ''));
				return !/^\s*(?:\d+[.)]|[-*+])\s/m.test(prose);
			}),
	},
	{
		// markdown-it gathers every link reference definition (`[q3]: https://…`) from the WHOLE deck, and a
		// reference link (`[the report][q3]`) on any slide, a pane's included, resolves against them. A slice holds only its
		// own slide, so a definition written on another slide is not there, and the preview printed the brackets as text
		// where the export drew a link (the checker on the pane reference-link fix). A definition-shaped line anywhere,
		// code included, takes the whole-deck render: over-triggering is the cheap direction, and decks that define
		// links are rare (two tracked Markdown files did on 2026-12-18).
		fact: 'link reference definition',
		why: 'a reference link resolves against definitions gathered from the whole deck, so a slice loses any written on another slide',
		probes: [/^ {0,3}\[[^\]\n]+\]:[ \t]*\S/m],
	},
	{
		fact: 'glossary: auto',
		why: 'appends a derived appendix slide built from terms across the whole deck, changing the slide count',
		probes: [/^\s*glossary\s*:\s*auto\b/m],
	},
	{
		// THE ONE THE PROXY MISSED. `cat-N` on a `split-panel proof` run is assigned from the
		// slide's ordinal among the deck's proof slides (`sequenceProofPanels`, lib/core/split-panels.js),
		// never authored. A slice rendered alone is always "the first proof slide" and takes `cat-1`,
		// so a leveled deck presented as six identical blue panels — the originally reported bug,
		// which survived the first cut of this gate because it paginates and tripped `pagination`
		// by luck. Verified on the real Present overlay: without this entry a three-slide proof run
		// with no `paginate` paints one hue for all three; with it, three.
		//
		// Matches `proof`/`capstone` WITHOUT requiring `split-panel` in the same directive, because
		// `deckClassPropagate` can supply that token from front matter. Over-triggering on a stray
		// `proof` class is the cheap direction.
		fact: 'split-panel proof run',
		why: 'cat-N is assigned from the slide\'s ordinal among the deck\'s proof slides, so a lone slice always takes cat-1',
		probes: [
			/^\s*class\s*:[^\n]*\b(?:proof|capstone)\b/m, // front matter (an old `_class` comment sets nothing since the cut)
		],
		// A slide record (`<!-- @meta{split-panel, class=proof} -->`), by its class words only.
		test: (deck) => slideRecords(deck).some((r) => r.words.has('proof') || r.words.has('capstone')),
	},
];

// `positionIsTrustworthy`, `deckSectionFor` and `supplyablePosition` USED TO LIVE HERE.
//
// They are pure string functions over the deck source, and they are the repair this whole file
// exists for: the position a slice may be handed so it stops numbering itself "1 of 1". They now
// live in `lib/diagnostics/slice-equivalence-core.mjs` (imported above), for one reason — the
// headless equivalence sweep (`npm run equiv`) could not import a docs-site module, so it rendered
// all 1201 corpus slides with NO supplied position and would have passed with this logic stubbed
// out entirely. One owner, both callers (HARD RULE #1). Read the supply rules there.
//
// `DECK_DERIVED_FACTS` deliberately did NOT move with them: the sweep renders every slide as a
// slice on purpose (that is what makes its rate the residual), so it has no use for the registry
// that decides which decks skip the slice route.

/**
 * WHICH deck-derived facts this deck trips, by name. `needsDeckContext` is "is this list
 * non-empty" — one source of truth, so the author-facing diagnostic can report the REASON the
 * preview took the expensive path without re-implementing the match.
 */
export function deckDerivedFactsFor(deck: string): string[] {
	const local = new Set<string>();
	const prev = segmentMemo;
	const next = new Map<string, readonly string[]>();
	for (const segment of deckSegments(deck)) {
		let hits = next.get(segment) ?? prev.get(segment);
		if (!hits) {
			segmentTests += 1;
			hits = DECK_DERIVED_FACTS.filter((f) => slideHalf(f, segment)).map((f) => f.fact);
		}
		next.set(segment, hits);
		for (const h of hits) local.add(h);
	}
	segmentMemo = next;
	return DECK_DERIVED_FACTS.filter((f) => local.has(f.fact) && (!f.deckTest || f.deckTest(deck))).map((f) => f.fact);
}

/** A fact's slide half: its probes, then its predicate. */
const slideHalf = (f: (typeof DECK_DERIVED_FACTS)[number], text: string) => f.probes.some((p) => p.test(text)) || (f.test ? f.test(text) : false);

/** The registry asked of the whole deck in one piece, with no memo: what `deckDerivedFactsFor` must always equal.
 *  The tests' oracle, and nothing else's. */
export function deckDerivedFactsUncached(deck: string): string[] {
	return DECK_DERIVED_FACTS.filter((f) => slideHalf(f, deck) && (!f.deckTest || f.deckTest(deck))).map((f) => f.fact);
}

// ── THE SEGMENT MEMO — each slide's answers, kept across keystrokes ──────────
// A keystroke changes one slide, and the registry used to re-test the whole deck: 17.9 ms of each key at 1,000 slides,
// most of it the divider mention and the records read again on 999 slides that had not changed (typing-latency census,
// engineering/decisions/2026-12-21-typing-latency-census.md §2). So the deck is cut into segments, each segment's
// slide-half answers are kept by its text, and a key re-tests only the segment whose text changed.
//
// KEYED BY THE SEGMENT'S TEXT, the same key a Lente slide record stands for (it changes exactly when its slide's text
// does), without handing Lente to this module. Generational, like the slide memo in slice-equivalence-core.mjs: each
// call keeps only this deck's segments, so memory stays at one deck. No parser-rules generation, unlike that memo:
// every slide half reads text with regexes and the record reader, never the boundary parser, so a change of parser
// rules cannot change a slide half's answer. The deck half that does parse goes through that memo, which checks it.
let segmentMemo = new Map<string, readonly string[]>();
let segmentTests = 0;

/**
 * The deck cut into segments whose concatenation is the deck, each starting at a `---` line, never inside a comment.
 *
 * WHY THESE CUTS KEEP EVERY TEST EXACT. Each segment after the first opens with its `---` line, so no line-anchored
 * probe can match across a cut: `^\s*` cannot eat a `---`. A test that reads inside a comment (a record, a `_class`)
 * sees the whole comment, because a cut never falls between a `<!--` and the first `-->` after it, and an opener with
 * no closer keeps the rest of the deck in one segment. A cut line ends at `\n` both sides, so a probe's `[^\n]*`,
 * which crosses a lone `\r`, never crosses a cut. The agenda test splits on `---` lines too, and every cut here is
 * one of its lines, so each of its chunks lies inside one segment. Fewer cuts are always safe, only slower.
 */
export function deckSegments(deck: string): string[] {
	const out: string[] = [];
	let start = 0;
	let commentEnd = -1;
	let nextOpen = deck.indexOf('<!--');
	// A cut line is bounded by `\n` on both sides, never by a lone `\r`: `[^\n]*` in a probe crosses a lone `\r`.
	const cut = /(^|\n)[ \t]*---[ \t]*\r?(?=\n|$)/g;
	for (let m = cut.exec(deck); m; m = cut.exec(deck)) {
		const at = m.index + m[1].length;
		while (nextOpen !== -1 && nextOpen < at) {
			const close = deck.indexOf('-->', nextOpen + 4);
			if (close === -1) {
				out.push(deck.slice(start));
				return out;
			}
			commentEnd = close + 3;
			nextOpen = deck.indexOf('<!--', commentEnd);
		}
		if (at < commentEnd || at === start) continue;
		out.push(deck.slice(start, at));
		start = at;
	}
	out.push(deck.slice(start));
	return out;
}

/** Drop the registry's memos. Tests only: they are pure-function caches, so clearing one costs a recompute. */
export function clearDeckFactsMemo() {
	segmentMemo = new Map();
	segmentTests = 0;
}

/** How many segments the registry has actually tested (memo misses). A one-slide edit tests one: a count, not a time. */
export function deckFactsSegmentTestCount() {
	return segmentTests;
}

/** How many segments the memo holds: the current deck's distinct segments, never an older deck's. Tests only. */
export function deckFactsMemoSize() {
	return segmentMemo.size;
}

/** "Is that list non-empty" — literally, so the two cannot drift apart. */
function needsDeckContext(deck: string): boolean {
	return deckDerivedFactsFor(deck).length > 0;
}

// ── Whole-deck render memo — ONE entry, module-level ─────────────────────────
// The deck-context render re-parses the WHOLE deck to learn one slide's true page number, and
// two common interactions repeat that parse with BYTE-IDENTICAL inputs:
//   · NAVIGATION — changing the shown slide changes only `slideIndex`; the deck, theme, mode and
//     author CSS are the same, so the engine's output is identical. Measured on the real built
//     Studio at 4× CPU on a 40-slide gallery deck, patch path, before this memo: a rail click
//     cost TOTAL 52.1ms p50 / RENDER 43.8ms, against 12.8ms / 6.8ms on `main` — a 4× regression
//     that crossed `createFrameScheduler`'s 50ms heavy threshold, so every navigation coalesced
//     instead of painting immediately.
//   · THE OVERVIEW GRID — every visible tile renders the SAME deck document and displays its own
//     section, so N tiles paid N identical parses for one modal.
// MODULE-level, not per-host, precisely so the grid's tiles share one entry. ONE entry, replaced
// on any miss, so memory stays bounded at a single render (~290KB for a 117-slide deck) instead
// of growing per host.
//
// The key is the complete set of inputs this module feeds `renderMarkdown`: the markdown, the
// resolved theme name, the mode, and both author-CSS channels. `baseUrl` and the preview flag are
// fixed per renderer. Anything else that could change the output has to change one of these.
//
// A KEYSTROKE MISSES BY CONSTRUCTION — the markdown changed — and that is correct: that parse is
// real work this memo must not pretend away. Collapsing it needs the engine-side incremental
// render path (engineering/decisions/2026-07-15-incremental-per-slide-render-cache.md), not a memo.
// On a hit `engineMs` is the real (near-zero) elapsed time and `stats` is absent, because no
// engine stages ran — the perf overlay tells the truth rather than a fabricated breakdown.
type DeckRender = { html: string; css: string; width?: number; height?: number };
// THE KEY IS A FILTER; THIS IS THE ANSWER. Both caches below key on `memoKey`, which HASHES the
// three long inputs (djb2-32 + length). A hash key alone decides a hit by 32 bits, so a collision
// serves ANOTHER DECK'S rendered slide into the preview frame — a confident, wrong slide, on a
// surface that ingests decks from a share link and from a model. `lib/core/slide-boundaries.mjs`
// makes exactly this argument for its own memo while these two did not, which Amendment 7 of
// 2026-07-30-preview-deck-context-and-render-cost.md logged as "either that principle is wrong or
// this is a live defect" (#1543).
//
// So every entry carries the inputs the key only hashed, and a hit is CONFIRMED against them
// before it is served: the hash narrows the lookup, the comparison decides it. The comparison is
// what a cache like this is allowed to trust — an equality over the exact bytes, not a digest of
// them — and a mismatch is simply a miss, so a collision costs a re-render rather than a wrong
// slide. Verified inside the getters, so no call site can forget it.
//
// The cost is a string compare on a hit. Both sides are usually the SAME string object (the deck
// the Studio holds, handed in again), which V8 settles by identity; the worst case is a memcmp of
// a 60KB deck source, ~microseconds against a 4-6ms render. The other key parts — theme, mode,
// samplesBase and the supplied page position — stay literal in the key and need no verification.
type KeyInputs = { source: string; extraCss: string; extraThemeCss: string };
const sameInputs = (a: KeyInputs, b: KeyInputs) => a.source === b.source && a.extraCss === b.extraCss && a.extraThemeCss === b.extraThemeCss;
let deckMemo: { key: string; inputs: KeyInputs; out: DeckRender } | null = null;
/** The whole-deck memo, served only when the entry's own inputs match the ones asked for. */
function deckMemoGet(key: string, inputs: KeyInputs): DeckRender | undefined {
	if (!deckMemo || deckMemo.key !== key) return undefined;
	if (!sameInputs(deckMemo.inputs, inputs)) return undefined;
	return deckMemo.out;
}
// SLICE CACHE — a small LRU of single-slide renders.
//
// The whole-deck memo made NAVIGATION nearly free: one memoized deck parse served all 40 slides,
// so changing the shown index cost a re-narrow and nothing more. Rendering slices instead is what
// took typing from 63ms of engine work per keystroke to 4ms, but it gave that back on navigation —
// every slide change became its own parse (~5.7ms on a gallery deck) where it used to be ~0.2ms.
//
// This restores it for the case that actually recurs: revisiting a slide. Presenting walks back and
// forth, the overview grid shows the same slides repeatedly, and an edit-then-return is the common
// authoring loop — all hits. A first linear pass still pays per slide, which is the honest floor for
// not parsing the deck.
//
// Bounded at 24 entries, ~1 slide of HTML each rather than a whole deck's worth, so the memory
// profile is smaller than the single whole-deck entry it supplements. Insertion-ordered Map: the
// oldest key is evicted, and a hit re-inserts to keep it warm.
const SLICE_CACHE_MAX = 24;
const sliceCache = new Map<string, { inputs: KeyInputs; out: DeckRender }>();
/** Drop the slice cache. Separate from `clearDeckMemo` on purpose — see the note there. */
export function clearSliceCache(): void {
	sliceCache.clear();
}
function sliceCacheGet(key: string, inputs: KeyInputs): DeckRender | undefined {
	const hit = sliceCache.get(key);
	if (!hit) return undefined;
	// A hashed key narrowed the lookup; the inputs decide it (see KeyInputs above). A mismatch is
	// a miss — the render below overwrites the entry, so a collision cannot serve twice either.
	if (!sameInputs(hit.inputs, inputs)) return undefined;
	sliceCache.delete(key); // re-insert so recency is the eviction order
	sliceCache.set(key, hit);
	return hit.out;
}
/**
 * Store a slice render, with its inputs DETACHED from the deck they were cut out of.
 *
 * The slice route's `source` is the Studio's `previewFm + slide`, and `slide` came from
 * `splitSlides`'s `text.slice(...)` — which V8 represents as a SlicedString over the WHOLE deck
 * body, wrapped in a ConsString. Keeping one of those alive keeps the entire deck source alive
 * with it, and every keystroke mints a new entry: up to 24 GENERATIONS of the deck retained by a
 * cache that used to hold nothing but engine output. Measured on the retention mechanism itself,
 * 24 entries cut from a 4MB deck held 96MB.
 *
 * The round-trip forces a fresh flat string, so what we keep is one slide's worth of characters
 * instead of a window onto the deck. It costs one copy of the SLICE (a few KB) per cache miss.
 * The whole-deck memo deliberately does not do this: its source IS the deck string the app is
 * already holding, so copying it would double a megabyte to save nothing.
 */
function sliceCachePut(key: string, inputs: KeyInputs, out: DeckRender): void {
	const detached: KeyInputs = { source: JSON.parse(JSON.stringify(inputs.source)), extraCss: inputs.extraCss, extraThemeCss: inputs.extraThemeCss };
	if (sliceCache.has(key)) sliceCache.delete(key);
	sliceCache.set(key, { inputs: detached, out });
	if (sliceCache.size > SLICE_CACHE_MAX) sliceCache.delete(sliceCache.keys().next().value as string);
}
// ── SANITIZE MEMO — the sanitized twin of the two caches above ───────────────
//
// Every route ends by handing the render's HTML to `sanitizeSlideHtml` before it enters the
// frame (HARD RULE #22): the full srcdoc write, the patch fast path, and the restyle fast path
// each sanitize once. That call is the largest single item left on a cheap deck — ~4.3ms on a
// 3.3KB prose deck and ~4.4ms on a 21KB gallery deck, flat across a 6.5x difference in bytes,
// which is a fixed per-call cost rather than content-proportional work (#1543; the span
// breakdown is in 2026-07-30-preview-deck-context-and-render-cost.md, Amendment 7).
//
// Part of that is now cheaper for everyone: the sanitizer configures DOMPurify once instead of
// per call (lib/core/sanitize-slide-html.mjs), which is ~0.8ms off every pass at a 4x throttle. This memo removes the pass entirely for the case that recurs — sanitizing a string
// we have already sanitized.
//
// WHEN IT HITS. The input is the render's HTML, so a hit means the SAME slide of the SAME deck
// under the SAME palette and mode:
//   · REVISITING A SLIDE — rail navigation back to a visited slide (the slice cache serves the
//     render, this serves the sanitize), the overview grid re-opened or scrolled back up, and
//     Present walking in reverse. The FIRST pass over a deck is all misses and no cache changes
//     that; what recurs is the second pass, which is why the bound below is a whole deck.
//   · TWO HOSTS ON ONE SLIDE — the editor preview and the Present overlay, or a focused tile
//     beside them, showing the same slide at the same time. The memo is module-level for this.
//   · TYPING IN A DIFFERENT SLIDE — the preview re-renders on every deck change, but on the slice
//     route the shown slide's own markdown is unchanged, so the render is served from the slice
//     cache and the HTML is byte-identical. Before this memo that re-render still paid a full
//     DOMPurify pass for a slide nobody had touched.
//
// WHEN IT DOES NOT, and this cost a claim: A PALETTE OR DARK-MODE FLIP MISSES. An earlier cut of
// this comment said the engine's HTML is theme-invariant, so the restyle path would re-sanitize a
// string it already had. It is not: every `<section>` carries `data-theme="<name>"` and
// `--theme:"<name>"`, and dark mode resolves to a DIFFERENT theme name (`palette + '-dark'`, line
// ~969), so both flips produce new bytes. The corpus sweep that "proved" invariance had rendered
// with no theme registered, where the engine stamps nothing — and the mocked unit test that
// backed it discarded the theme argument. `test/unit/engine/theme-invariant-html.test.js` now
// pins what is actually true: the NAME is the whole difference, so if palette-derived markup ever
// appears, that test fails and this paragraph gets re-read.
// A KEYSTROKE MISSES BY CONSTRUCTION — the html is new — and that is correct: that sanitize is
// real work, and it is why the per-call config saving above matters more than this memo does.
//
// WHY THIS IS SOUND UNDER HARD RULE #22. The rule is that untrusted markup reaches a preview
// frame only through the sanitizer; what this changes is *how many times* the same bytes make
// that trip. `sanitizeSlideHtml` is a pure function of its input — one lazily-built DOMPurify
// instance, a fixed config, no per-call state, pinned by an interleaved purity case in
// test/unit/core/sanitize-slide-html.test.js — and the key here is the WHOLE INPUT STRING, not a
// hash of it: a hit means this exact byte string was sanitized by this exact function, so the
// answer cannot be another string's. That is the same bargain `renderDeck`'s per-section sanitize
// cache in deck-preview.js has been shipping since #1298, keyed the same way and locked by
// deck-preview.sanitize-cache.test.ts. The three sinks below no longer name the sanitizer
// themselves, so `single-slide-render.sanitize-memo.test.ts` carries a CENSUS of them — the gate
// is a whole-file text match and cannot tell three guarded sinks from one.
//
// DELIBERATELY NOT SHARED WITH deck-preview.js's cache. That one is per-host state holding one
// render's worth of sections — up to a 117-slide deck's worth — and folding it into a bounded
// module-level LRU would make a big deck evict itself every keystroke. Two caches, two working
// sets, no interference in either direction.
//
// SIZED FOR ONE DECK, not off the slice cache. An early cut set this to `SLICE_CACHE_MAX` (24) on
// the argument that a slide whose RENDER can be served without the engine is exactly a slide whose
// SANITIZE can be served without DOMPurify. That is false in both directions, and the code above
// says so: this memo takes an entry on EVERY render of EVERY host, including the ones the render
// caches skip (no `slideIndex` → `key === null`), while a palette flip mints a slice-cache entry
// and no memo hit at all. Worse, 24 is the wrong size for the interaction it exists for: the
// overview grid and a Present walk-back have a WHOLE DECK as their working set, which is the
// sequential scan an under-sized LRU serves worst — at 24 entries, walking a 40-slide deck and
// back missed 16 of the 40 on the way back.
//
// So the bound is a deck: the largest deck we ship is 119 authored slides / 117 engine sections
// (`test/integration/baseline-decks/gallery.md`), rounded up to 128. Measured over 1332 sections
// of the committed corpus, a slide's HTML is p50 1.4K code units, p90 4.0K, p99 29K — and that
// same 119-slide gallery is 654K units in total, a third of the budget below. A whole deck fits,
// which is the property that matters; the p99 is what the caps are for.
//
// The two size caps are in UTF-16 CODE UNITS (`String.length`), which is what we can count for
// free; heap is up to 2x that. The TOTAL cap evicts oldest-first until the memo is under it. The
// PER-ENTRY cap is the more useful of the two: an entry that alone would take an eighth of the
// budget is not stored at all, because caching it means evicting most of a deck to serve one
// slide — and then paying a multi-megabyte string hash on every later lookup for the privilege.
// No committed deck comes near it (the largest single slide is 76K units), so it is a guard
// against a slide with an inlined base64 image rather than a tuning knob. Over either cap the
// memo simply holds less; it never holds a wrong answer.
const SANITIZE_MEMO_MAX = 128;
const SANITIZE_MEMO_MAX_UNITS = 2_000_000;
const SANITIZE_MEMO_MAX_ENTRY_UNITS = SANITIZE_MEMO_MAX_UNITS / 8;
const sanitizeMemo = new Map<string, string>();
let sanitizeMemoUnits = 0;
/** Drop the sanitize memo (tests). Not called by `dispose()`, for the reason `clearDeckMemo`
 *  gives about the slice cache: this is module-level state shared by every live host. And NOT
 *  called by `clearSliceCache()` either — the two hold different things, so a test that clears the
 *  render caches to force a cold ENGINE pass still gets a warm sanitize if the same html comes
 *  back, which is exactly what production does. A test that wants a cold sanitize asks for it. */
export function clearSanitizeMemo(): void {
	sanitizeMemo.clear();
	sanitizeMemoUnits = 0;
}
/**
 * `sanitizeSlideHtml`, minus the DOMPurify pass when this EXACT string already made the trip.
 *
 * THE SANITIZER IS ALWAYS THE ANSWER — no path through this function returns MARKUP that DOMPurify
 * has not approved, and there must never be one (HARD RULE #22; a falsy input is not markup). The three
 * markup sinks below call this instead of `sanitizeSlideHtml` directly, so this body is the
 * whole guard for all of them; `single-slide-render.sanitize-memo.test.ts` carries a census that
 * fails if a sink stops routing through it or if this stops calling the sanitizer.
 */
function sanitizeOnce(html: string): string {
	// Falsy in, falsy out, uncached — the same answer `sanitizeSlideHtml` gives for a falsy input
	// (there is no markup to strip), reached without a second call to it so the census below keeps
	// counting exactly one guard in this file. Memoizing it is what this avoids: the entry's
	// `length` would enter the unit accounting, where a non-string from some future caller reads
	// NaN and a NaN total silently disables the size cap for the rest of the session.
	if (!html) return html;
	const hit = sanitizeMemo.get(html);
	if (hit !== undefined) {
		sanitizeMemo.delete(html); // re-insert so recency is the eviction order
		sanitizeMemo.set(html, hit);
		return hit;
	}
	const safe = sanitizeSlideHtml(html);
	const units = html.length + safe.length;
	if (units > SANITIZE_MEMO_MAX_ENTRY_UNITS) return safe; // too big to be worth a deck's worth of entries
	sanitizeMemo.set(html, safe);
	sanitizeMemoUnits += units;
	// `size > 0` is not decoration: the unit accounting is exact today (a hit returns before the
	// insert, and the decrement mirrors the increment), but if it ever over-counted, a loop without
	// it would drain the map and then read `.length` off `undefined` — a TypeError thrown from a
	// markup sink that sits OUTSIDE the render's try/catch, i.e. a dead preview instead of a slower
	// one. Degrade to holding less, never to throwing.
	while (sanitizeMemo.size > 0 && (sanitizeMemo.size > SANITIZE_MEMO_MAX || sanitizeMemoUnits > SANITIZE_MEMO_MAX_UNITS)) {
		const oldest = sanitizeMemo.keys().next().value as string;
		sanitizeMemoUnits -= oldest.length + (sanitizeMemo.get(oldest) as string).length;
		sanitizeMemo.delete(oldest);
	}
	return safe;
}
/** The measured-split module once a slide the structural split cuts has loaded it (lazy; a 16:9 deck never loads it).
 *  Measuring is the default (`fit:` absent or `pack`, resolve-fit.js `fitPacks`); `fit: heal` and the other names decline. */
let measuredSplitModule: typeof import('../lib/measured-split') | null = null;
function memoKey(markdown: string, theme: string, mode: string, extraCss: string, extraThemeCss: string): string {
	// Hash the long strings; keep theme/mode literal so a collision cannot cross palettes.
	return `${theme}|${mode}|${hashString(markdown)}|${markdown.length}|${hashString(extraCss)}|${hashString(extraThemeCss)}`;
}
/** Drop the whole-deck memo — used by tests, and safe to call at any time (it only costs a
 *  re-render). Deliberately does NOT touch `sliceCache`: `dispose()` calls this, and `dispose()`
 *  is PER-RENDERER while the slice cache is module-level and shared. Clearing it here meant one
 *  `DeckPreview` unmounting — leaving Present, closing the overview grid, a mobile pane swap —
 *  wiped every other host's entries, which is precisely the three cases the cache exists for.
 *  Use `clearSliceCache()` when you genuinely want it gone (tests). */
export function clearDeckMemo(): void {
	deckMemo = null;
}
/** Live renderer instances that have actually rendered, so `dispose()` releases the SHARED
 *  whole-deck memo only when the last host on the page goes away. Recycling (#1463) turned unmount
 *  into a scroll-frequency event, and a per-renderer teardown must not wipe module-level state its
 *  siblings are still using — the argument `clearDeckMemo` above already makes for the slice cache.
 *  Tests reset it via `__resetLiveRenderersForTest`. */
let liveRenderers = 0;
/** Test-only: reset the live-renderer refcount. Vitest shares module state across cases in a file,
 *  so a test that constructs renderers without disposing them would otherwise leak the count into
 *  the next case and stop the memo from ever being released. */
export function __resetLiveRenderersForTest(): void {
	liveRenderers = 0;
}

// Scan the just-rendered slide for dropped-to-black SVG chart paint (the #956
// signal), feeding the live VizDiagnosticsOverlay — but ONLY while it's subscribed
// (off = free). Deferred ~650ms like the overflow re-read: an SVG chart is stamped
// by the runtime shortly after load, and a `mermaid` slide renders its SVG async,
// so an immediate scan would miss them. Best-effort: a cross-doc read can throw
// during teardown. getDoc is a thunk so a torn-down/replaced frame resolves late.
function scheduleVizScan(getDoc: () => Document | null | undefined): void {
	if (!hasVizScanListeners()) return;
	setTimeout(() => {
		try {
			const doc = getDoc();
			if (doc?.querySelector('.feybon svg')) recordVizScan(scanBlackFills(doc), performance.now());
			else if (doc) recordVizScan([], performance.now()); // no SVG on this slide → clear stale findings
		} catch {}
	}, 650);
}

// ── ONE PARSED STYLESHEET FOR EVERY PREVIEW FRAME ───────────────────────────────────
// The engine sheet is ~640KB and, per 2026-07-11-preview-performance-diagnosis, "a pure
// function of theme-name + geometry". A thumbnail grid renders every tile at the SAME theme
// and the SAME geometry, so all of its frames want a BYTE-IDENTICAL sheet — and until this
// cache they each inlined their own copy into their own `<style>`, which a browser has no way
// to recognize as the same thing. Fifteen tiles meant fifteen parses and fifteen CSSOMs.
//
// Handing every frame ONE URL instead lets the engine share the parsed sheet. Measured over 16
// same-origin frames, cost per frame for the sheet alone:
//
//   delivery                 Chromium      WebKit (what iOS runs)
//   inline <style>            11.1 MB          12.9 MB
//   <link> to one url          6.4 MB           5.2 MB
//
// — a 42% cut on Chromium and 60% on WebKit, with all 16 frames verified still styled. A
// `blob:` url shares exactly as well as an `http:` one (measured, both engines), which is what
// makes this reachable at all: the sheet is composed at runtime, so there is no static URL to
// point at. The preview CSP leaves `blob:` open by design and declares no `default-src`, so
// nothing there needs changing (docs/src/playground/preview-csp.js).
//
// KEYED BY CONTENT, AND THE FULL STRING IS COMPARED, not just its hash. `hashString` collisions
// are a live concern in this file — `single-slide-render.cache-keys.test.ts` exists because one
// silently served a stale sheet — and serving the wrong 640KB of CSS is a worse failure than a
// cache miss. The retained strings are the ones `theme-fetch` already holds, so keeping them
// here costs a reference, not a copy.
const sheetCache = new Map<string, { url: string; ident: string }>();
/** Enough for the working set a Studio session actually has — a theme, its dark twin, and a
 *  couple mid-edit — without holding blobs for sheets nothing is pointing at any more. */
const SHEET_CACHE_MAX = 6;

/**
 * Resolve every `url()` in a stylesheet against the DOCUMENT, before it goes into a blob.
 *
 * REQUIRED, and it is the one thing that makes a blob sheet render identically rather than
 * merely load. A stylesheet's relative URLs resolve against the STYLESHEET's base, and a
 * `blob:` URL is an opaque-path URL with nothing to resolve against — so `url(/…/playfair-400.woff2)`,
 * which is perfectly correct inline, becomes unfetchable the moment the same bytes are served
 * from a blob. It fails SILENTLY and in the most expensive possible way: the sheet itself parses
 * (3595 rules, all colors and layout correct), so every structural check passes while the deck
 * renders in fallback faces. Measured before this call existed: 37 of 37 `@font-face` entries at
 * `status: "error"` against 37 loaded inline, and the headline measuring 828px — the fallback
 * width exactly — against 877px.
 *
 * `theme-fetch.ts` already absolutizes font URLs once, to a ROOT-relative path, for the inline
 * case; that is the right answer there and not enough here. This is the same footgun one level
 * out, and the reason it is done at the blob boundary rather than in the fetcher is that only
 * this path needs a scheme-and-host URL — every other consumer embeds the text in a document
 * that has a real base.
 *
 * `data:` and `blob:` values are already absolute and left alone.
 */
function absolutizeUrls(css: string, base: string = typeof document !== 'undefined' ? document.baseURI : ''): string {
	if (!base) return css;
	// Each real `url(…)`, read by the CSS tokenizer (Segno P5): one in a comment or a string is not rewritten, and an escaped
	// address is resolved as the browser decodes it. The resolved address goes back where the written one was, so it is
	// escaped for that place: inside quotes, its quote, a backslash and a newline; unquoted, also the characters an unquoted
	// url() cannot hold (quotes, parentheses, whitespace). `new URL()` leaves `'` and `(` as they are.
	return rewriteCssUrls(css, (_raw: string, { value, quoted, rawFrom }: CssUrl) => {
		if (!value || /^(?:[a-z][a-z0-9+.-]*:|#)/i.test(value)) return undefined; // data:, blob:, https:, #frag
		let href: string;
		try {
			href = new URL(value, base).href;
		} catch {
			return undefined;
		}
		const quote = quoted ? css[rawFrom - 1] : '';
		return href.replace(quoted ? /[\\\n]|["']/g : /[\\\s"'()]/g, (c) => (quoted && (c === '"' || c === "'") && c !== quote ? c : c === '\n' ? '\\a ' : `\\${c}`));
	});
}

/** For tests only: `absolutizeUrls` against an explicit base. */
export const __absolutizeUrlsForTest = absolutizeUrls;

/**
 * THE MODE RULE: the one rule a dark palette adds to its light twin, as the engine scopes `:root`.
 *
 * Every `palettes/*-dark` is `@import '<base>'; :root { color-scheme: dark; }`, so the Studio's mode button, which
 * renders `<palette>-dark`, gets back the same ~1.5 MB sheet plus this one rule (and two more blank lines). Shared
 * whole, that new sheet is a new url, and the frame re-parsed all of it: 252 ms a toggle at 4x CPU, against 38 ms
 * when the theme was an inline swap (docs/scripts/frame-bench.mjs, 2026-12-06). Split, the sheet is the light
 * twin's, already loaded, and the rule rides in `<style id="feybon-sheet-mode">` right after the sheet link.
 *
 * WHY THE CASCADE IS UNCHANGED. The rule's only declaration is `color-scheme`, so it competes with nothing else.
 * It moves from its place in the sheet to just after the sheet, past only text with no `color-scheme` in it (the
 * engine's geometry block). So it is split only when it sits at the top level (not inside an at-rule) and no
 * `color-scheme` follows it; otherwise the sheet is shared whole, as before.
 */
const MODE_RULE = /article\.feybon > :where\(section\):not\(\[\\20 root\]\)\s*\{\s*color-scheme\s*:\s*dark\s*;?\s*\}/g;

type SplitSheet = { sheet: string; mode: string; ident: string };
const splitMemo = new Map<string, SplitSheet>();

/** Brace depth at `at`, skipping comments and strings; -1 inside a comment. */
function depthAt(css: string, at: number): number {
	let depth = 0;
	for (let i = 0; i < at; i++) {
		const c = css.charCodeAt(i);
		if (c === 47 && css.charCodeAt(i + 1) === 42) {
			const end = css.indexOf('*/', i + 2);
			if (end < 0 || end >= at) return -1;
			i = end + 1;
		} else if (c === 34 || c === 39) {
			for (i++; i < at && css.charCodeAt(i) !== c; i++) if (css.charCodeAt(i) === 92) i++;
		} else if (c === 123) depth++;
		else if (c === 125) depth--;
	}
	return depth;
}

/** The mode rule's span in `css` where it may be split out, or null. */
function modeRuleSpan(css: string): [number, number] | null {
	let last: RegExpExecArray | null = null;
	for (const m of css.matchAll(MODE_RULE)) last = m;
	if (!last) return null;
	const end = last.index + last[0].length;
	if (css.includes('color-scheme', end) || depthAt(css, last.index) !== 0) return null;
	return [last.index, end];
}

function withoutModeRule(css: string): string {
	const span = modeRuleSpan(css);
	return span ? css.slice(0, span[0]) + css.slice(span[1]) : css;
}

/**
 * `css` as the shared sheet (`sheet`), the mode element's text (`mode`), and the sheet's identity (`ident`): the
 * sheet with each run of blank lines read as one newline, which is what a dark twin adds. A run after a backslash is
 * left alone, since a backslash-newline inside a string is a line continuation. Memoized: the engine hands back the
 * same composed string render after render, and this reads all of it.
 */
export function splitModeRule(css: string): SplitSheet {
	const hit = splitMemo.get(css);
	if (hit) return hit;
	const span = modeRuleSpan(css);
	const sheet = span ? css.slice(0, span[0]) + css.slice(span[1]) : css;
	const split = { sheet, mode: span ? css.slice(span[0], span[1]) : '', ident: sheet.replace(/(?<!\\)\n{2,}/g, '\n') };
	splitMemo.set(css, split);
	while (splitMemo.size > SHEET_CACHE_MAX) splitMemo.delete(splitMemo.keys().next().value as string);
	return split;
}

/**
 * A URL serving `css`, shared with every other frame that wants the same bytes — or `null`
 * where object URLs are unavailable, in which case the caller inlines as before.
 *
 * The null path is not dead code: it is what keeps this module renderable under jsdom and any
 * non-browser host, and it keeps the fallback on the SAME cascade order as the live path.
 */
function sharedSheetHref(css: string, preparedAbsoluteCss?: string): string | null {
	if (!css) return null;
	if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
	// Keyed and compared on the sheet's identity (`splitModeRule`), so a palette and its dark twin, which differ only
	// in the rule the mode element carries and in blank lines, share one url: a mode toggle then swaps no sheet.
	const { sheet, ident } = splitModeRule(css);
	const key = `${ident.length}:${hashString(ident)}`;
	const hit = sheetCache.get(key);
	if (hit) {
		// Compare the BYTES, never just the key — a collision here serves another theme's sheet.
		if (hit.ident === ident) {
			sheetCache.delete(key); // re-insert at the tail: this is the most recently wanted sheet
			sheetCache.set(key, hit);
			return hit.url;
		}
		sheetCache.delete(key);
		URL.revokeObjectURL(hit.url);
	}
	try {
		const url = URL.createObjectURL(new Blob([preparedAbsoluteCss === undefined ? absolutizeUrls(sheet) : withoutModeRule(preparedAbsoluteCss)], { type: 'text/css' }));
		sheetCache.set(key, { url, ident });
		while (sheetCache.size > SHEET_CACHE_MAX) {
			const oldest = sheetCache.keys().next().value as string | undefined;
			if (oldest === undefined) break;
			const drop = sheetCache.get(oldest);
			sheetCache.delete(oldest);
			// A frame that already LOADED this url keeps its stylesheet regardless — revoking frees
			// the blob, it does not un-style a live document. The case that WOULD bite is a frame
			// whose srcdoc names this url but has not fetched it yet: revoke first and that tile
			// paints unthemed, permanently, with nothing to retry. It takes SHEET_CACHE_MAX distinct
			// sheets in flight to reach here at all (a fast theme-cycle), so the window is small and
			// so is the insurance — hold the blob a few seconds past eviction and let the pending
			// load win. Worst case is one stale blob alive for that long.
			if (drop) setTimeout(() => URL.revokeObjectURL(drop.url), 10_000);
		}
		return url;
	} catch {
		return null;
	}
}

/** The load a `<link id="feybon-sheet">` is still waiting on, so a second swap to the same sheet can share it. */
const sheetLoads = new WeakMap<Element, Promise<void>>();

/**
 * Point a live frame's shared-sheet `<link>` at `url` without a flash.
 *
 * Assigning `href` in place would drop the old sheet the moment the new one is fetched, and a
 * blob fetch is fast but not synchronous — so the frame can paint one frame unstyled, on the
 * exact path (a theme toggle) this file already went to some trouble to make seamless. Adding
 * the new link AFTER the old one and removing the old on load keeps a styled document at every
 * instant: while both are attached the later one wins the cascade, which is the new one.
 *
 * Returns a promise that settles once the new sheet has loaded (or failed, or 2 s have passed), or
 * `null` when the frame already holds that sheet. The restyle path waits on it before it patches
 * the body: patching first painted the NEW slide under the OLD sheet, and a pane slide's table
 * jumped to its centered place when the new sheet arrived (seen on iPhone WebKit, where parsing
 * a ~1.5 MB sheet takes long enough to see).
 */
function swapSharedSheet(doc: Document, url: string): Promise<void> | null {
	const current = doc.getElementById('feybon-sheet') as HTMLLinkElement | null;
	if (!current) return null;
	// Already the sheet we want. If it is still LOADING (an earlier render swapped to it and is waiting),
	// share that wait, so a second render never writes its body ahead of the sheet it needs.
	if (current.getAttribute('href') === url) return sheetLoads.get(current) ?? null;
	const next = doc.createElement('link');
	next.rel = 'stylesheet';
	next.setAttribute('href', url);
	next.id = 'feybon-sheet';
	current.id = 'feybon-sheet-outgoing';
	const loaded = new Promise<void>((resolve) => {
		const drop = () => {
			sheetLoads.delete(next);
			current.remove();
			resolve();
		};
		next.addEventListener('load', drop, { once: true });
		next.addEventListener('error', drop, { once: true });
		current.after(next);
		// A frame torn down mid-swap fires neither event; without this the outgoing sheet would stay
		// attached and keep winning nothing — harmless, but it would accumulate one per toggle.
		setTimeout(drop, 2000);
	});
	sheetLoads.set(next, loaded);
	return loaded;
}

/** Test seam: the sheet swap alone, so its settle-on-load contract is pinned without a live iframe. */
export const __swapSharedSheetForTest = swapSharedSheet;

/**
 * Build a single-slide renderer bound to a theme source + runtime URL. Returns:
 *   - renderInto(host, markdown, mermaid, paletteOverride?, extra?, modeOverride?, extraCss?, opts?) → Promise<RenderStatus>
 *     (`opts.slideIndex` → `markdown` is a whole deck; show only that section, so the
 *      engine's page number is computed against the real deck — see keepOnlySection)
 *   - whenReady()       → Promise<void> (triggers on-demand engine load)
 *   - onThemeChange(cb) → re-run cb (debounced) on a data-palette/-mode flip
 *   - scaleFrame(host)  → re-fit the host's iframe (after a reveal/resize)
 *   - ready()           → window.FeybonPlayground present?
 */
// The page of a split run each preview host last showed, so a caret line that places nowhere (a
// blank line between bullets) keeps the page instead of flashing the cover. Keyed by host, and
// scoped to the deck and slide it was picked on.
const splitPageByHost = new WeakMap<HTMLElement, { deck: string; slide: number; page: number }>();

export function createSingleSlideRenderer(opts: SingleSlideOptions) {
	const { themeBase, runtimeUrl, engineUrl, specimen, chromeless, liveLayout } = opts;
	// Refcount membership for the shared whole-deck memo (see dispose()). Claimed on the first
	// RENDER, never at construction — because construction is not paired 1:1 with a dispose.
	// The old home page's room cards and restyle carousel (retired in #3783) both wrote `useRef(createSingleSlideRenderer(...))`,
	// and JavaScript evaluates that argument on EVERY render while `useRef` keeps only the first
	// instance; each pairs it with exactly one dispose. Counting at construction therefore drifted
	// upward once per re-render — and the carousel auto-cycled every 2.6s, so the landing
	// page's count would climb forever and the memo would never be released. Only the harmless
	// direction (the count cannot reach zero early), but it made a benign React idiom load-bearing
	// for module-level state, which the next host would break again with no gate to catch it.
	// Keying on first render makes the refcount independent of how a caller constructs.
	let counted = false;
	const countIn = () => {
		if (counted) return;
		counted = true;
		liveRenderers += 1;
	};
	const dagreUrl = opts.dagreUrl || '';
	// Read here, not in renderInto: its own `opts` argument shadows this one.
	const scaleImages = !!opts.scaleImages;
	const captureWrite = opts.captureWrite;
	// The flags that change the document a write builds, outside its body. A bake carries the ones it was
	// made with, and only a renderer with the same ones may adopt it (adoptBake).
	const flagsKey = `${specimen ? 'S' : ''}${chromeless ? 'C' : ''}${liveLayout ? 'L' : ''}${scaleImages ? 'I' : ''}`;
	const themes = createThemeFetcher(themeBase);
	// The default deck's build-composed sheet (preview-sheet.ts) is reached by dynamic import, which keeps it
	// off every page that never shows a focused default deck; in the Studio, studio-boot.ts already loaded it.
	const sheetModule = () => import('../lib/preview-sheet');
	// THE PRECOMPOSED RENDERER, built by the first render that takes the sheet path and reused by every render after.
	// While the engine keeps accepting the sheet, neither theme is ever registered, so EVERY render of a default deck
	// takes this path, not only the first. Re-issuing the dynamic import and building a new renderer per render made
	// each one wait before the engine started: 20 to 60 ms per rail click at 4x CPU, against a 6 ms engine render,
	// measured with timing probes (studio-preview-perf.spec.ts, prose deck navigation; the regression bisected to
	// PR #3645). One per palette and MODE: the `primary` gate fixes the rest (a shipped palette, no saved theme), so what a
	// render captures is its theme (`cuoio` or the dark twin `cuoio-dark`, which the engine serves from the same sheet) and
	// `themes.ensure(palette, mode)`; the engine is the page's one FeybonPlayground.
	const preparedRenderers: Partial<
		Record<string, Promise<((source: string, o: Parameters<typeof renderMarkdown>[3]) => Promise<Awaited<ReturnType<typeof renderMarkdown>> & { absoluteCss?: string }>) | undefined>>
	> = {};

	// Teardown bookkeeping — everything THIS renderer instance creates that would
	// otherwise outlive it: the per-host ResizeObservers, the hosts it registered
	// in the module-level scaleTargets Map (a GC ROOT — the leak vector), the
	// theme-change MutationObserver(s) on the immortal document.documentElement,
	// and the pending 4s reveal timers. dispose() releases them. Without it a
	// REMOUNTING host — HeroPreview's Preview<->Source tab flip, the Slide
	// Overview (one host per slide), the Studio overlays — leaks a fully-parsed
	// ~560KB theme iframe per cycle, invisible to GC because scaleTargets roots it.
	// See engineering/decisions/2026-07-17-preview-accumulation-leaks.md.
	const ownedObservers = new Set<ResizeObserver>();
	const ownedHosts = new Set<HTMLElement>();
	const themeObservers = new Set<MutationObserver>();
	const themeUnsubscribes = new Set<() => void>();
	const ownedTimers = new Set<ReturnType<typeof setTimeout>>();
	const ownedIntervals = new Set<ReturnType<typeof setInterval>>();
	// Latch: renderInto is async (awaits theme fetch + the engine render), so an
	// unmount can land mid-render. Without this the settling continuation would
	// re-register the host in scaleTargets + re-add its observer AFTER dispose()
	// emptied those sets — re-rooting the detached iframe the fix is meant to free.
	// dispose() sets it; the continuation bails before it touches the DOM.
	let disposed = false;

	// Last sanitize duration (ms), stashed by srcdoc() and read by renderInto for
	// the perf-overlay RENDER group. A closure var (not a return value) keeps the
	// srcdoc signature — and the #22 sanitize call site — untouched; renderInto
	// copies it into a local right after the call so a second concurrent host
	// can't clobber the sample.
	let lastSanitizeMs = 0;
	// The web origins the reader allowed for the render in flight (renderInto `opts.webOrigins`),
	// read by `srcdoc()` for the frame's policy. Part of the frame sig, so a change rewrites the
	// frame: the policy lives in <head>, which the patch and restyle paths never touch.
	let webAllow: string[] = [];
	let webBlocked: Array<{ origin: string }> = [];

	// PREVIEW FONTS ARE THE THEME'S, not a second supply (2026-08-17 loading audit §3, §9.5).
	// This module used to prepend `previewFontFaceCss()` — 17 @font-face rules pointing at
	// docs-bundled woff2 — on top of the theme CSS below. Its stated reason was that "the
	// engine's Google-Fonts @import is inert inside the srcdoc <style>", and that @import is
	// GONE: tools/build-css.js emits self-hosted @font-face into feybon.css, and
	// theme-fetch.ts rewrites those URLs for the preview. The two supplies declared the SAME
	// 17 family/weight/style combinations, so the frame fetched every text face twice under
	// two URL schemes (~288KB). Worse, the docs-side supply is weight-collapsed — 17
	// filenames over only 6 distinct files — so several of those weights were the wrong bytes.
	// `previewFontFaceCss` itself stays: share-export.ts still needs it for a STANDALONE
	// exported deck, which carries no theme CSS of ours.

	// The inner text of the srcdoc's resident `<style id="feybon-theme">` — the ONE place a
	// slide's theme, mode, size-box, and author CSS are baked. Extracted so srcdoc() (full write)
	// and the RESTYLE fast path (renderInto) build it identically: a theme/mode change swaps THIS
	// string into the live document's existing <style> instead of rewriting the whole srcdoc, so
	// no new iframe realm is minted per palette/mode toggle (the theme-toggle realm-churn leak,
	// 2026-07-20-studio-audit-instrument-fix). @font-face is position-independent but kept up top
	// to document intent; color-scheme is forced to the rendered mode so a theme's `light-dark()`
	// pairs resolve as chosen; author-supplied `extraCss` (Foundry Layout Studio's live layout
	// styles) is appended AFTER the theme, the same order the Workbench previews it.
	/**
	 * The FRAME half — everything that must sit BEFORE the engine sheet in the cascade.
	 *
	 * The split is what lets the engine sheet move into a shared `<link>` (see
	 * `sharedSheetHref`) without changing which rule wins. `singleSlideFrame` emits
	 * `.feybon>section{width;height}` and frame-css.js is explicit that it "must AGREE with the
	 * engine scaffold's `article.feybon > section`" — so the two DO collide, and today the
	 * engine's copy wins by coming later. Emitting this as one element, the sheet as the next,
	 * and the author's CSS as the last keeps that order byte-for-byte; collapsing any two of them
	 * would silently hand the win to the other side, which is exactly the disagreement that
	 * comment warns renders the slide at the wrong size.
	 */
	function frameStyleContent(mode: 'light' | 'dark', geom: Geom): string {
		return (
			singleSlideFrame(geom.width, geom.height) +
			':root{color-scheme:' +
			mode +
			// TRANSPARENT, so nothing of this document's own sits BEHIND the slide. It used to
			// paint the engine's generic `#e7e7ea` / `#0c0c0c` — a fixed gray belonging to
			// neither the deck nor the app, invisible only for as long as the slide covered the
			// frame exactly. `slide-corners: rounded` makes it visible by construction: the slide's
			// clip exposes whatever is behind it at every corner, and a stray gray arc there is
			// precisely the artifact this register exists to remove (#1649). With nothing here,
			// the corner shows the HOST's surface, which is the honest answer — outside the
			// slide is the app. The host still guards the pre-paint white flash the old fill was
			// also doing double duty for: `iframe.live { background: var(--bg) }` (landing.css)
			// paints the element itself, which is what iOS Safari flashes, not the document.
			'}html,body{background:transparent}' +
			// A slide is laid out at a fixed 1280 CSS px and scaled down to fit the pane, so on a phone
			// iOS Safari's text autosizing sees a wide page in a narrow view and enlarges long text
			// blocks (not headings), which pushed a three-card slide past the frame. The slide's own
			// type scale is the contract, so opt out. UNVERIFIED on iOS: no iOS surface reachable from CI.
			'html{-webkit-text-size-adjust:100%;text-size-adjust:100%}' +
			// PREVIEW-ONLY (this srcdoc builder is never an export path): a motion-eligible chart figure the
			// live host has pre-hidden starts invisible, so the viewer never sees the static poster flash
			// before the async Anima host mounts + reveals it (hidden → build → settle). `visibility:hidden`
			// keeps the figure's box (no reflow / no Fit-math corruption on reveal, unlike display:none). The
			// class is added ONLY by the live parent host — never by engine output — so it is inert in export.
			'.anima-prehide{visibility:hidden}' +
			// PREVIEW-ONLY too: in the editing preview (`data-feybon-live-layout`), a logo wall the runtime has not stamped
			// yet is held back exactly as a `measuring` one is (logo-wall.styles.css). The stamp comes when the runtime's pass
			// runs, which can be a frame after the slide's markup lands, so the unpacked grid painted once first
			// (logo-wall-first-visit.spec.ts: 1 run in 48 at eight workers). Only the lists the stamp takes (the stage's first
			// child, holding marks: lib/transformers/logo-marks.js), so a wall the stamp does not take is never hidden. And a
			// wall the stamp never REACHES (the runtime failed to load, or an earlier transform threw) is not stranded: past
			// the measure kit's cap (4 s, measure-kit.js DEFAULT_CAP_MS) plus a margin, the animation shows it as the grid,
			// which is what the preview showed before. A stamp removes the match, and the animation with it.
			'@keyframes fey-logo-unhold{to{visibility:visible}}' +
			'html[data-feybon-live-layout] section.logo-wall>.cell-stage>ul:first-child:not([data-logo-wall]):has(>li>.logo-mark){visibility:hidden;animation:fey-logo-unhold 0s 4.5s forwards}'
		);
	}

	/** The AUTHOR half — everything that must sit AFTER the engine sheet. Foundry's live
	 *  layout styles, which have always been appended last so they can override the theme. */
	function authorStyleContent(extraCss = ''): string {
		// A value that opens with the deck's `style:` (renderInto's `authorCss`) carries its own labels.
		return !extraCss ? '' : extraCss.startsWith(DECK_STYLE_MARK) ? extraCss : '/* studio-extra-css */\n' + extraCss;
	}

	/**
	 * Text safe to embed in a `<style>` element (HARD RULE #22, stylesheet channel).
	 *
	 * EVERY caller-influenced string still passes through it, and that is unchanged by the
	 * shared-sheet split. The two channels are the composed theme CSS (which carries a Studio
	 * theme's label + description in its comment header, and the description is model-populated)
	 * and `extraCss` (the author's live layout styles). The theme CSS now usually leaves
	 * through a `<link>`, where the `</style` break-out this guards against cannot occur at
	 * all — RAWTEXT is a property of the `<style>` ELEMENT, and a linked sheet is never parsed
	 * as markup. It is sanitized anyway rather than exempted: the fallback path DOES inline it
	 * when object URLs are unavailable, and one unconditional call is cheaper to keep correct
	 * than a rule about which delivery is in play.
	 *
	 * The RESTYLE fast path sets this via `.textContent`, which is a DOM write and cannot
	 * be broken out of — it takes the sanitized string anyway so the two paths produce a
	 * byte-identical resident `<style>`, and so no future caller has to know which is which.
	 */
	function styleElementText(text: string): string {
		return sanitizeStyleText(text);
	}

	/**
	 * The three style elements a preview document carries, in cascade order, as markup: `head` is the frame
	 * box, `body` the engine sheet and the author's CSS, which open <body> (the srcdoc builder says why).
	 *
	 * `sheetUrl` non-null → the engine sheet rides a shared `<link>` and only the small frame
	 * and author halves are inlined. Null → everything inlines, in the same order, which is
	 * exactly what this builder emitted before the split.
	 */
	function styleMarkup(css: string, mode: 'light' | 'dark', geom: Geom, extraCss: string, sheetUrl: string | null): { head: string; body: string } {
		const frame = '<style id="feybon-frame">' + styleElementText(frameStyleContent(mode, geom)) + '</style>';
		// The mode element sits right after the link, where the rule it carries stood in the cascade (`splitModeRule`).
		// Inline, the sheet keeps the rule and the element is empty; the restyle path finds it by id either way.
		const sheet = sheetUrl
			? '<link id="feybon-sheet" rel="stylesheet" href="' + sheetUrl + '"><style id="feybon-sheet-mode">' + styleElementText(splitModeRule(css).mode) + '</style>'
			: '<style id="feybon-sheet">' + styleElementText(css) + '</style><style id="feybon-sheet-mode"></style>';
		// Keeps the id the RESTYLE path and single-slide-render.cache-keys.test.ts already know.
		const author = '<style id="feybon-theme">' + styleElementText(authorStyleContent(extraCss)) + '</style>';
		return { head: frame, body: sheet + author };
	}

	// Render the slide at its INTRINSIC `@size` box and scale the iframe ELEMENT
	// (never the SVG) to fit the host — sidesteps the Safari foreignObject scaling
	// bug (see frame-css.js + index.astro srcdoc note). `geom` is the render's
	// reported { width, height } (px).
	function srcdoc(html: string, css: string, mode: 'light' | 'dark', drawn: boolean, geom: Geom, extraCss = '', preparedAbsoluteCss?: string): string {
		// Every script this document carries is stamped with the page's nonce, and its CSP refuses
		// any script without it: an inline handler or a `<script>` that got past the sanitizer does
		// not run (lifecycle note §4; `scriptSources` in lib/core/subresource-csp.mjs).
		const n = ' nonce="' + PREVIEW_SCRIPT_NONCE + '"';
		// Strip script-bearing content before it enters this same-origin,
		// un-sandboxed frame (#616 T-CONTENT) — the runtime/Mermaid scripts are
		// appended separately below, so they're untouched.
		const tSanitize = performance.now();
		html = sanitizeOnce(html);
		lastSanitizeMs = performance.now() - tSanitize;
		const styles = styleMarkup(css, mode, geom, extraCss, sharedSheetHref(css, preparedAbsoluteCss));
		let s =
			// The theme <style> carries an id so the RESTYLE fast path (renderInto) can find
			// and swap it in place on a theme/mode change — no srcdoc rewrite, no new realm.
			// `data-feybon-chromeless` (opts.chromeless) rides on the <html> tag rather than
			// the body or the section: the runtime reads it once at boot, before it has a
			// section to consult, and the restyle/patch fast paths never rewrite this tag —
			// so the flag survives every re-render short of a full write, which rebuilds it.
			// `data-feybon-live-media`: this frame is ON SCREEN, so a picture still loading shows the
			// Underpainting (lib/core/image-painting.js), held still on a LITE device (live-media-attr.ts). An export capture never sets it.
			'<!doctype html><html' + (specimen ? ' data-feybon-specimen' : '') + (chromeless ? ' data-feybon-chromeless' : '') + (liveLayout ? ' data-feybon-live-layout' : '') + previewDiagramsAttr(drawn && !!runtimeUrl) +
			// `data-feybon-preview`: a person reads this frame, so the runtime settles only the faces its
			// laid-out text uses and re-measures when a later one lands (lib/runtime/index.js
			// `isPreviewFonts`). Without it the runtime force-loads every declared face (28 files, the
			// emoji subsets among them), `fonts.ready` goes pending again, and the reveal below waits out
			// its whole PREVIEW_FONT_GATE_MS backstop on a cold load: about 1.5 s on the phone profile.
			liveMediaAttr() + ' data-feybon-preview><head><meta charset="utf-8">' +
			// Remote-subresource containment, before any content (#1753). A plugin's document stylesheets sit beside the
			// runtime (lib/plugins/plugin-assets.mjs), so their origin, if remote, joins font-src.
			previewCspMeta({ assetUrls: pluginStyleUrls(runtimeUrl), webOrigins: webAllow, blocked: webBlocked, scriptNonce: PREVIEW_SCRIPT_NONCE }) +
			styles.head +
			// The diagram library's fetch starts with the document, not after the runtime boots.
			// A library whose kind the page's draw host offers is drawn in the host's own sandboxed frame, so the preview frame loads none.
			// The preload carries the nonce too: under 'strict-dynamic' a script preload without it is refused.
			(drawn && runtimeUrl ? drawnLibraryPreload(runtimeUrl, window.__feybonDrawHost?.kinds).replaceAll('<link rel="preload" as="script"', '<link rel="preload" as="script"' + n) : '') +
			// <HEAD> HOLDS NOTHING THAT MAKES THE PARSER WAIT: the CSP, the frame box (which hides `.feybon` until the reveal)
			// and the preload above. The engine sheet's `<link>` and the font gate's `<script src>` open <body> instead.
			// In <head>, Firefox counts the document as render-blocked until the parser reaches <body>, and the parser sat
			// there waiting on the sheet and the agent's fetch. Meanwhile the Studio's ResizeObservers make every rendering
			// step flush layout for the whole frame tree (Gecko `FlushLayoutForWholeBrowsingContextTree`), which forced this
			// document's layout to start early and logged "Layout was forced before the page was fully loaded" on every
			// write. Measured in Firefox 159 with a page that has one ResizeObserver and writes this document: 9 of 9
			// writes warned with the two in <head>, 7 of 9 with only the link moved, 0 of 9 with both in <body>
			// (#4194). Nothing is shown early: the frame box keeps the content hidden, and the end-of-body scripts
			// still wait for the sheet, as they wait for any stylesheet the parser met first.
			'</head><body>' +
			// THREE elements in cascade order — frame box (in <head>, above), then the engine sheet (shared across
			// every frame that wants the same bytes), then the author's CSS. Each carries an id so
			// the RESTYLE fast path below can update it in place without rewriting the srcdoc.
			styles.body +
			// The font gate BEFORE the slide markup — and here the placement is LOAD-BEARING rather
			// than merely consistent. This document does not reveal itself: the parent
			// fades the iframe in from `scaleFrame`, which POLLS. `facesReady` decides
			// "is there a gate in this document?" by whether the flag exists, and
			// `.feybon` is parsed long before an end-of-body script runs — so with the
			// agent at the end of <body> the poll read `undefined`, concluded "no gate",
			// and revealed at 117ms against a settle at ~520ms. Correctly wired, and a
			// no-op. At the top of <body> it is still parsed before `.feybon`. See lib/core/preview-font-gate.mjs.
			agentTag(frameAgentsUrl(runtimeUrl), 'fontgate', {}, n) +
			html;
		// Read off the SANITIZED html above rather than taken as a caller flag the way
		// `mermaid` is: the marker is on the element the pass draws, so a host cannot
		// forget to set it. `data-sc-model` is emitted only by the DEFAULT state-chart
		// variant — the `inline` variant is chips and needs no engine — and data-* attributes
		// survive DOMPurify. Content AND url, so a missing URL emits nothing.
		//
		// BEFORE the runtime tag: classic scripts run in document order, and the runtime's
		// pass reads `globalThis.__feybonDagre` synchronously on its first draw.
		// A flowchart always needs it (`data-fc-model`, on every flowchart figure).
		if ((html.indexOf('data-sc-model') !== -1 || html.indexOf('data-fc-model') !== -1) && dagreUrl) {
			s += '<scr' + 'ipt' + n + ' src="' + dagreUrl + '"></scr' + 'ipt>';
		}
		s += '<scr' + 'ipt' + n + ' src="' + runtimeUrl + '"></scr' + 'ipt>';
		// Preview-only link guard: an external link tap (a video poster, a contact/qr
		// URL) must not navigate — and blank — this scaled srcdoc frame on iOS. Also
		// carries the video-playback bridge (window.__videoPlay) for the Studio.
		s += agentTag(frameAgentsUrl(runtimeUrl), 'link', {}, n);
		s += '</body></html>';
		return s;
	}

	/**
	 * Create the host's `iframe.live`: hidden until its first document paints, sized to the slide's
	 * intrinsic box, and re-fit on every host resize. Shared by the full write and `adoptBake`, so a
	 * baked first document lives in exactly the frame a render would have made.
	 */
	function mountLiveFrame(host: HTMLElement, geom: Geom): HTMLIFrameElement {
		// UNDO TRIPWIRE: on iOS, mounting this frame (and every `srcdoc` write below) empties WebKit's own
		// undo list, so Safari's undo gestures stop reaching Filo until the Studio's undo doorbell re-arms
		// it (docs/src/components/studio/undo-doorbell.ts). A new frame anywhere in the Studio does the same.
		const fr = document.createElement('iframe');
		fr.className = 'live';
		fr.setAttribute('title', 'Live-rendered Feybon slide');
		fr.setAttribute('scrolling', 'no');
		fr.setAttribute('tabindex', '-1');
		// Fixed intrinsic slide box, scaled to fit via a CSS transform set in
		// scaleFrame. transform-origin top-left so the scaled box aligns to the
		// host's corner (without it, scaling shrinks around center → offset).
		fr.style.position = 'absolute';
		fr.style.top = '0';
		fr.style.left = '0';
		fr.style.border = '0';
		fr.style.width = geom.width + 'px';
		fr.style.height = geom.height + 'px';
		fr.style.transformOrigin = 'top left';
		// Invisible until the FIRST srcdoc actually paints (revealed by scaleFrame's
		// content gate). A freshly-appended iframe with no srcdoc is `about:blank`,
		// which iOS Safari paints as an OPAQUE WHITE document ON TOP OF the element's
		// CSS `background` — so a cold load flashed a white slide card. `opacity:0`
		// makes the whole element (white content included) transparent, so the dark
		// pane behind covers that window. The reveal flips it to 1 in one step and fades the frame's SLOT instead
		// (`frameSlot`, `fadeInSlot`): an animated opacity on the frame itself costs a slide-sized compositing layer.
		fr.style.opacity = '0';
		// An opacity:0 element is still HIT-TESTABLE (unlike visibility:hidden, which the
		// reveal used to be) — so while hidden the frame would intercept scroll/clicks meant
		// for what's behind it (e.g. the landing hero preview) during the load window. Hold
		// pointer-events off until scaleFrame reveals it (which clears this alongside opacity).
		fr.style.pointerEvents = 'none';
		// NOT appended here: the first write puts it in `host` after its `srcdoc` is set (writeSrcdoc's `parent`). Firefox
		// gives a srcdoc document the service worker only when `srcdoc` was set before the frame entered the page, so an
		// empty frame appended first would draw nothing offline (lib/srcdoc-write.js). Both callers write in the same task.
		// The CONTENT-DRIVEN reveal poll is armed below, at the srcdoc-write site, so it
		// covers EVERY full write (this first mount AND every subsequent edit) — not just
		// the create branch. See the block after `fr.srcdoc = …` (#1163).
		if (typeof ResizeObserver !== 'undefined') {
			// The callback honors the module-level drag gate above; the host is
			// registered so a resume can re-fit it once, authoritatively.
			// Sweep dead hosts on each registration so no-drag sessions
			// (where the resume-time prune never runs) stay bounded too.
			for (const h of scaleTargets.keys()) if (!h.isConnected) scaleTargets.delete(h);
			scaleTargets.set(host, () => scaleFrame(host));
			// Keep the observer instance (was anonymous) so dispose() can
			// disconnect it — and remember the host so dispose() can also drop
			// its scaleTargets entry (the module-level root that leaks it).
			const ro = new ResizeObserver(() => {
				if (!scaleSuspended) scaleFrame(host);
			});
			ro.observe(host);
			ownedObservers.add(ro);
			ownedHosts.add(host);
		}
		return fr;
	}

	/**
	 * Write a BUILD-TIME first document into `host` before the engine has loaded, and keep the state a
	 * full write of it would have left, so the first real render patches it in place
	 * (engineering/decisions/2026-11-08-studio-newcomer-bake.md, option A).
	 *
	 * The bake carries the write's PARTS, never a finished document: this renderer builds the document
	 * with its own `srcdoc()`, so the frame gets this page load's script nonce, this origin's policy and
	 * the shared sheet's blob, exactly as a write here would. Nothing in the bake can stand in for them.
	 *
	 * Adopts only when the bake describes the render about to happen: the same markdown and slide, the
	 * palette and mode the page resolves, this renderer's flags and runtime, and a host with no frame
	 * yet. Anything else answers `false` and the first render writes as it always has. A bake whose
	 * signature turns out not to match the live render is still safe: the restyle path swaps its sheet
	 * in place, and past that the full write replaces it (srcdoc over srcdoc adds no history entry).
	 */
	function adoptBake(host: HTMLElement, bake: NewcomerBake, want: { markdown: string; slideIndex?: number; paletteOverride?: string; modeOverride?: 'light' | 'dark' }): boolean {
		// The outcome rides on the host as `data-feybon-bake`, so a test or a person in devtools can see
		// whether this visit adopted the bake and, when it did not, which check refused it.
		const refuse = (why: string) => {
			host.setAttribute('data-feybon-bake', 'refused:' + why);
			return false;
		};
		try {
			if (disposed || !host.isConnected) return false;
			if (host.querySelector('iframe.live')) return refuse('written');
			if (!bake || bake.v !== 1 || !bake.write || !bake.host) return refuse('shape');
			const { palette, mode: docMode } = currentPaletteMode(want.paletteOverride);
			const mode = want.modeOverride ?? docMode;
			if (bake.runtimeUrl !== runtimeUrl) return refuse('runtime');
			if (bake.flags !== flagsKey) return refuse('flags');
			if (bake.palette !== palette || bake.write.mode !== mode) return refuse('theme');
			if (bake.slideIndex !== (want.slideIndex ?? -1)) return refuse('slide');
			if (bake.src !== bakeSourceKey(want.markdown)) return refuse('source');
			const liveHost = host as LiveHost;
			const { write } = bake;
			const geom = write.geom;
			liveHost.__feybonGeom = geom;
			// The bake is made with no web images allowed or blocked; a deck that had any is not baked.
			webAllow = [];
			webBlocked = [];
			const fr = mountLiveFrame(host, geom);
			let settle: () => void = () => {};
			liveHost.__feybonDocLoad = new Promise<void>((resolve) => {
				settle = resolve;
			});
			// Held on the host so a full write that replaces the bake (or a dispose) can release every render still
			// waiting on it, instead of leaving each to wait out DOC_LOAD_WAIT_MS on a document that is gone.
			liveHost.__feybonDocSettle = () => settle();
			let loadRan = false;
			const onLoad = () => {
				if (loadRan) return;
				loadRan = true;
				liveHost.__feybonPendingLoad = false;
				scaleFrame(host);
				applyDebug(fr, { force: null });
				installVideoBridge(fr.contentWindow);
				installCollageBridge(fr.contentWindow);
				settle();
			};
			fr.onload = onLoad;
			liveHost.__feybonPendingLoad = true;
			liveHost.__feybonShownSlide = bake.host.shownSlide;
			liveHost.__feybonShownGen = liveHost.__feybonRenderGen ?? 0;
			// writeSrcdoc, not `fr.srcdoc =`: a rewrite keeps Firefox's service worker serving the frame (lib/srcdoc-write.js).
			// Stamped like a full write (`stampWrite`), so a render that writes while this bake still loads knows the bake
			// for the older document if it commits late.
			const bakeGen = (liveHost.__feybonWriteGen = (liveHost.__feybonWriteGen ?? 0) + 1);
			writeSrcdoc(fr, stampWrite(docOrMount(fr, host, () => srcdoc(write.html, write.css, mode, write.drawn, geom, write.extraCss)), bakeGen), frameSlot(host));
			scaleFrame(host);
			// The same content-driven reveal poll a full write arms, for the same reason: iOS drops srcdoc `onload`.
			let ticks = 0;
			const poll = setInterval(() => {
				ticks++;
				if (disposed || !host.isConnected || liveHost.__feybonPendingLoad === false || ticks > 300) {
					clearInterval(poll);
					ownedIntervals.delete(poll);
					if (liveHost.__feybonRevealPoll === poll) liveHost.__feybonRevealPoll = undefined;
					// Release the waiters on EVERY exit, not only when the budget runs out: a host that left the page stops
					// this poll, and a waiter left parked would sit out the whole wait (see the full write's poll).
					settle();
					return;
				}
				scaleFrame(host);
				if (frameHasPainted(fr)) onLoad();
			}, 100);
			ownedIntervals.add(poll);
			liveHost.__feybonRevealPoll = poll;
			host.classList.add('is-live');
			liveHost.__feybonFrameSig = bake.host.frameSig;
			liveHost.__feybonFrameCss = bake.host.frameCss;
			liveHost.__feybonRestyleSig = bake.host.restyleSig;
			host.setAttribute('data-feybon-bake', 'adopted');
			return true;
		} catch (e) {
			console.error('newcomer bake not adopted', e);
			return refuse('error');
		}
	}

	/** Scale the fixed-box iframe to fill its (16:9) host; driven by host width. */
	function scaleFrame(host: HTMLElement) {
		const fr = host.querySelector<HTMLIFrameElement>('iframe.live');
		if (!fr) return;
		const w = host.clientWidth;
		// Scale by the slide's OWN box (stashed by renderInto), not a hardcoded
		// 1280×720 — otherwise a 4K (3840-wide) slide is scaled 3× too large. The
		// element's CSS pins it to HD by default, so a non-HD deck also needs the
		// element resized to its real box here before the transform fits it.
		const geom = (host as LiveHost).__feybonGeom || { width: DEFAULT_W, height: DEFAULT_H };
		// Armed on EVERY fit, not only at reveal: faces that land between the gate's backstop and
		// the reveal would otherwise announce themselves to no one (the handler ignores a frame
		// that is not yet visible, so arming early costs nothing).
		armLateFonts(fr);
		fr.style.width = geom.width + 'px';
		fr.style.height = geom.height + 'px';
		// The screen canvas (see renderInto): a resize that carries the slide across the line re-renders it on the
		// other canvas, once, after the resize settles.
		// Not while `withSize` is still loading: the render waiting on it reads the host's width when it resumes, so it
		// already lands on the right canvas, and a re-render here would supersede it and leave its caller a stand-down
		// instead of the render's own result.
		const sc = (host as LiveHost).__feybonScreenCanvas;
		const sizeLoading = !!withSizeLoad && !withSizeCore;
		if (sc && w > 0 && !sc.pending && !sizeLoading && screenCanvas(sc.deckSize, w, window.devicePixelRatio || 1) !== sc.canvas) {
			sc.pending = true;
			setTimeout(() => {
				if (!disposed && host.isConnected && (host as LiveHost).__feybonScreenCanvas === sc) sc.rerender();
			}, 150);
		}
		if (w > 0) {
			fr.style.transform = 'scale(' + (w / geom.width).toFixed(5) + ')';
			// The slide's EDGE is the engine's (base.modifiers.css, "The slide's EDGE"): it draws a
			// 1px keyline in the deck's own --border, and needs only to know how many slide-percent
			// one screen pixel is — 100 / the slide's on-screen width (lib/core/slide-frame.mjs).
			// Stamped on the frame's root on every fit, so a resize or a new document keeps it.
			try {
				fr.contentDocument?.documentElement?.style.setProperty('--slide-edge-k', String(slideEdgeK(w)));
				trackGridFrame(fr);
				// The grid's names and lines at a constant SCREEN size: the slide is scaled to fit, so 13 slide pixels can
				// read as 7. Cartiglio's tokens take the size; the frame's root carries it, as it does the edge.
				const k = geom.width / w;
				fr.contentDocument?.documentElement?.style.setProperty('--cartiglio-grid-size', `${(12 * k).toFixed(2)}px`);
				fr.contentDocument?.documentElement?.style.setProperty('--cartiglio-grid-line-width', `${k.toFixed(3)}px`);
				syncCalloutGrid(fr);
			} catch {
				/* a torn-down or cross-origin frame has no edge to size */
			}
			// Reveal once we have (a) a real width to scale to — else the frame shows UNSCALED
			// at its intrinsic 1280px and the centered content falls outside the box (blank) —
			// AND (b) the srcdoc has actually PAINTED its slide, detected by a `.feybon` in the
			// frame's document. Keying on CONTENT, not the `onload` event, is load-bearing:
			// iOS Safari fires `onload` UNRELIABLY for srcdoc (re)assignment, which left the
			// frame stuck hidden forever (rev:NO on-device — the "blank"). Content-presence is
			// onload-independent AND closes the white about:blank window (about:blank has no
			// `.feybon`, so the pre-load scaleFrame below can't reveal a blank white frame).
			// Reveal by flipping the frame's OPACITY 0→1 and fading its slot in over ~180ms (`fadeInSlot`) rather
			// than a hard visibility cut, so the slide eases in over the loader instead of
			// popping — no flicker. opacity:0 hides the about:blank white just as well.
			// …AND (c) the document's own faces have landed. Every engine `@font-face` is
			// `font-display: swap`, so a frame revealed at first paint shows the FALLBACK
			// solve and then re-solves when the real face arrives — measured on the landing
			// page as two layouts, at 195ms and 516ms. Nothing reports it: the slide box is
			// pinned to its `@size`, so no box overflows and no fit channel fires.
			//
			// `facesReady` is a POLL, not an await, precisely because this reveal is a poll
			// whose interval stops at first paint (see the reveal poll below) — so it also
			// ARMS a one-shot wake on the frame's own gate promise, and the reveal happens
			// on that wake even after the poll is gone. It answers `true` whenever it cannot
			// tell (no agent, a cross-realm throw), which keeps a document that ships
			// without the gate behaving exactly as it did before.
			if (fr.style.opacity === '0' && frameHasPainted(fr) && facesReady(fr, host)) {
				fr.style.opacity = '1';
				fadeInSlot(fr);
				// Restore hit-testing on reveal — an opacity:0 iframe is still hit-testable, so it was
				// held `pointer-events:none` (below) to not swallow scroll/clicks during the load window.
				fr.style.pointerEvents = '';
			}
		}
	}

	/**
	 * The gate's backstop (PREVIEW_FONT_GATE_MS) reveals a frame whose faces have NOT landed —
	 * a slow phone link can take longer — and when they land the text re-lays out in front of
	 * the reader: the title "shifts a beat after it appears". The gate reports that case as a
	 * `feybon:fonts-late` event, and this answers it by dropping the frame to transparent for
	 * the frame the new layout paints in, then fading it back in over the same 180ms reveal
	 * transition. A fade instead of a jump; nothing is hidden for longer than one ease.
	 * Armed once per document.
	 *
	 * An adaptive IMAGE whose size lands late does NOT use this: the runtime re-fades only that
	 * slide's text (`data-img-relayout`, lib/transformers/image-adaptive.js), because blanking the
	 * whole frame also blanked the photo's loading painting for a beat.
	 */
	function armLateFonts(fr: HTMLIFrameElement) {
		try {
			const win = fr.contentWindow as (Window & { __feybonLateArmed?: boolean }) | null;
			if (!win || win.__feybonLateArmed) return;
			win.__feybonLateArmed = true;
			// Through the SLOT, from transparent, for the frame the new layout paints in; the frame stays revealed.
			const fadeThrough = () => {
				if (disposed || fr.style.opacity !== '1') return;
				fadeInSlot(fr);
			};
			win.addEventListener('feybon:fonts-late', fadeThrough);
		} catch {
			/* a torn-down or cross-realm frame has nothing to re-fade */
		}
	}

	/**
	 * Have the frame's own `@font-face` files landed?
	 *
	 * Answers from the flag `lib/core/preview-font-gate.mjs` publishes inside the
	 * document, and — the half that makes it safe — arms a ONE-SHOT wake on the same
	 * gate's promise so a reveal still happens after the caller's poll has stopped.
	 * The gate always resolves (it races its own backstop timer), so this can delay a
	 * reveal but never prevent one.
	 *
	 * Returns TRUE whenever it cannot tell: no agent in the document, a realm that
	 * throws on access, a frame torn down mid-read. A preview that appears with the
	 * old shift is a defect; a preview that never appears is a broken page, and this
	 * file has already paid for that once (the iOS srcdoc `onload` "blank").
	 */
	function facesReady(fr: HTMLIFrameElement, host: HTMLElement): boolean {
		try {
			const win = fr.contentWindow as (Window & { __feybonFontsSettled?: boolean; __feybonFontsReady?: Promise<void> }) | null;
			if (!win || typeof win.__feybonFontsSettled !== 'boolean') return true;
			if (win.__feybonFontsSettled) return true;
			// Arm once per DOCUMENT, not per call — scaleFrame runs on every resize and
			// on every poll tick, and a `.then` per tick would queue hundreds of wakes.
			const armed = (host as LiveHost).__feybonFontWake;
			if (armed !== win.__feybonFontsReady) {
				(host as LiveHost).__feybonFontWake = win.__feybonFontsReady;
				const wake = () => {
					if (!disposed && host.isConnected) scaleFrame(host);
				};
				win.__feybonFontsReady?.then(wake, wake);
			}
			return false;
		} catch {
			return true;
		}
	}

	/** Can a prepared sheet serve this deck? It is composed for HD and without any plugin's fonts, so another size or a deck
	 *  that uses such a plugin renders the normal way, and asking for the sheet would only delay that. */
	const sheetFits = (source: string, faced = pluginsUsed(analysisText(source), FACED_PLUGINS, { outsideCode: true })): boolean => !faced.length && /^(hd)?$/.test(deckSizeOf(source));
	/** What `prefetchTheme` has already asked for: it runs before every render, and only its first call for a theme has work to do. */
	const prefetched = new Set<string>();

	/** True once the engine bundle has loaded. */
	function ready(): boolean {
		return Boolean(window.FeybonPlayground);
	}

	/**
	 * Fire the theme CSS + preview-font fetches WITHOUT waiting on the engine —
	 * `theme-fetch.ts`'s `fetch()` is a pure network call cached by name, so this
	 * can run in parallel with `whenReady()`'s engine-bundle load instead of
	 * behind it. `renderInto`'s later `themes.ensure()` reuses the same cached
	 * promise (a no-op network-wise) once the engine is ready to register it.
	 * Best-effort only: a network error here is swallowed — `renderInto`'s own
	 * `ensure()` still surfaces it through the normal render-failure path.
	 */
	function prefetchTheme(paletteOverride?: string, modeOverride?: 'light' | 'dark', focused?: boolean, source = ''): void {
		const { palette, mode } = currentPaletteMode(paletteOverride);
		const asked = `${palette} ${modeOverride ?? mode}`;
		if (prefetched.has(asked)) return;
		prefetched.add(asked);
		// The focused preview of a deck in a shipped palette, light or dark, renders from its build-composed sheet
		// (renderInto below), so warm that instead of feybon.css and the palette.
		if (focused && hasPreparedSheet(palette) && sheetFits(source)) {
			void sheetModule().then((m) => m.preparePaletteCss(themeBase, palette)).catch(() => {});
			return;
		}
		void themes.fetch('feybon').catch(() => {});
		void themes.fetch(palette).catch(() => {});
		if ((modeOverride ?? mode) === 'dark') void themes.fetch(palette + '-dark').catch(() => {});
	}

	/**
	 * Render `markdown` into `host` (creating/updating its `iframe.live`), themed
	 * by the current (or overridden) palette + mode. Resolves to a status object.
	 */
	function renderInto(
		host: HTMLElement,
		markdown: string,
		drawn: boolean,
		paletteOverride?: string,
		// Opt-in: render against a RAW in-memory theme (e.g. Foundry's live
		// derived theme) instead of fetching `<themeBase><name>.css`. Registered
		// once per distinct name. Existing callers omit it → unchanged behavior.
		extra?: { name: string; css: string },
		// Opt-in: render in a SPECIFIC light/dark mode instead of the global
		// `<html data-mode>` — lets a surface audition a theme in both modes (the
		// Foundry specimen toggle) without flipping the whole page. Existing
		// callers omit it → mode still follows data-mode.
		modeOverride?: 'light' | 'dark',
		// Opt-in: raw author CSS appended after the theme (Foundry's Layout Studio
		// previews a live local layout's styles). Existing callers omit it.
		extraCss?: string,
		// Opt-in extras, as an object so future additions don't grow this positional list.
		// The DECK-CONTEXT render (see narrowToSlide above): `markdown` is a WHOLE DECK and only
		// one section is shown, so the engine's page number is computed against the real deck.
		// All three fields travel together — pass all or none:
		//   · `slideIndex`  — 0-based index of the shown slide in the caller's authored list;
		//   · `slideCount`  — how many slides the caller believes the deck has. Narrowing happens
		//     ONLY if the engine's section count matches, because otherwise the index does not
		//     mean what the caller thinks and would show the WRONG SLIDE;
		//   · `slideMarkdown` — the shown slide alone (front matter + that slide). Rendered as
		//     the fallback when the counts disagree: the right slide, numbered 1 of 1.
		// Existing callers omit all of it → the whole render is shown, unchanged.
		opts?: {
			slideIndex?: number;
			/** Stable identity for the DECK, not its text. The one fact the source cannot
			 *  supply for a single-slide deck — see lib/core/swap-kind.mjs. */
			deckId?: string;
			slideCount?: number;
			slideMarkdown?: string;
			/** The caret line's text, for a slide that SPLITS: the preview shows the page of the run
			 *  that holds it (split-page-pick.ts). Ignored for an unsplit slide. */
			caretText?: string;
			/** An explicit page of a split run (0-based; past the end means the last page), from the
			 *  host's own navigation: a swipe, an arrow key, the ‹ › buttons. It wins over the caret
			 *  while the host passes it. Ignored for an unsplit slide, and without `caretText`. */
			pageIndex?: number;
			/** How many rendered slides each of the caller's slides becomes, index-aligned with them
			 *  (length `slideCount`), passed only when one becomes more than one: a panes slide the
			 *  engine SPLITS into one slide per pane (docs/src/components/studio/pane-pages.ts). With
			 *  it the whole-deck render narrows to the right SECTION after a split instead of failing
			 *  alignment, and a split panes slide shows one page at a time, like a structural split.
			 *  A map whose length is not `slideCount` is ignored. */
			paneCounts?: number[];
			/** The page of the shown slide's pane split that holds the caret, or absent to keep the
			 *  page shown. `pageIndex` wins over it, as it wins over the caret for a structural split. */
			panePage?: number;
			/** Marks THE preview the author is looking at — the one the fidelity overlay may describe.
			 *  Opt-IN, and it fails closed: see the report gate below. */
			focused?: boolean;
			/** Web origins the reader chose to load images from, for this deck (trio follow-up
			 *  11). Every other web image renders as a placeholder, and the frame's policy refuses
			 *  it. Absent = none allowed, the default for every surface. */
			webOrigins?: string[];
			/** Internal: this render is the retry after the measured split FAILED for this slide. It draws each
			 *  chart for the room its key insight takes (`measured: false`), as Present does, and runs only the
			 *  structural split. It carries the failed render's start time and coalesce count, so the perf overlay
			 *  reports the whole wait. Set by renderInto itself, never by a host. */
			unmeasured?: { tStart: number; coalesced: number };
		},
	): Promise<RenderStatus> {
		const PG = window.FeybonPlayground;
		if (!PG) return Promise.resolve({ ok: false, slides: 0, error: 'engine not loaded' });
		// The arguments as the host passed them, before the 4K canvas below rewrites `markdown` and `opts`: the
		// unmeasured retry re-enters with these, so it takes the same canvas route as this call did.
		const entryMarkdown = markdown;
		const entryOpts = opts;
		// A render on an ALREADY-DISPOSED renderer is a no-op that returns the same sentinel the
		// mid-flight bails use. Bail BEFORE `countIn()`: otherwise a `dispose()`-then-`renderInto()`
		// order joins the refcount permanently — `counted` flips true, and dispose() will not
		// decrement a second time (`wasDisposed`) — so the shared memo is pinned for the page's
		// life. Latent rather than live (every shipped host tears its render triggers down before
		// disposing), but it is the same upward drift the construction-time seam had, relocated to
		// an unguarded edge, and one line closes the class instead of the instance.
		if (disposed) return Promise.resolve({ ok: false, slides: 0, error: 'renderer disposed' });
		countIn(); // first render joins the shared-memo refcount — see createSingleSlideRenderer
		// THE SCREEN CANVAS (lib/core/screen-canvas.mjs): a 4K deck is laid out on HD wherever the slide is shown at
		// 2,560 device px or fewer across, because WebKit pays every layer inside a 4K frame at 3840x2160 times the
		// density squared, and an iPhone presenting one reloaded the tab (owner, 2026-11-20). Sharpness does not follow
		// the canvas, only memory does. The rewrite is the deck's `size:` line only, the same `withSize` the CLI's
		// `--size` and the export panel use; exports render on their own and never pass through here. scaleFrame
		// re-renders the host when a resize carries it across the line (a window made full screen on a 4K display).
		{
			// Every call takes a turn here, before any wait, so a render deferred for `withSize` below can tell that a
			// newer one has started and stand down instead of drawing an older deck over it.
			const canvasCall = ((host as LiveHost).__feybonCanvasCall = ((host as LiveHost).__feybonCanvasCall ?? 0) + 1);
			const deckSize = deckSizeOf(markdown);
			if (/^4k$/i.test(deckSize.trim())) {
				const original = { markdown, slideMarkdown: opts?.slideMarkdown };
				const canvas = screenCanvas(deckSize, host.clientWidth, window.devicePixelRatio || 1);
				const prev = (host as LiveHost).__feybonScreenCanvas;
				(host as LiveHost).__feybonScreenCanvas = {
					deckSize,
					canvas,
					pending: false,
					rerender: () => {
						void renderInto(host, original.markdown, drawn, paletteOverride, extra, modeOverride, extraCss, opts && { ...opts, slideMarkdown: original.slideMarkdown, unmeasured: undefined });
					},
				};
				if (prev?.pending) prev.pending = false;
				// `withSize` lives in lib/core/sizes.js, a CommonJS module the bundler cannot trim: about 1 KB gzipped that
				// every route would load to serve only a 4K deck shown small. It loads on that path, once per page, and the
				// render waits for it rather than drawing the 4K frame first (that frame is the one that reloaded the tab).
				if (canvas && !withSizeCore) {
					return loadWithSize().then(() => {
						// A disposed renderer needs no check here: the call below meets renderInto's own `disposed` latch first.
						if (!host.isConnected || (host as LiveHost).__feybonCanvasCall !== canvasCall) {
							return { ok: false, slides: 0, error: 'renderer disposed' };
						}
						return renderInto(host, original.markdown, drawn, paletteOverride, extra, modeOverride, extraCss, opts);
					}, () => ({ ok: false, slides: 0, error: 'the 4K screen canvas could not load lib/core/sizes.js' }));
				}
				if (canvas && withSizeCore) {
					const withSize = withSizeCore;
					markdown = withSize(markdown, canvas);
					if (opts?.slideMarkdown) opts = { ...opts, slideMarkdown: withSize(opts.slideMarkdown, canvas) };
				}
			} else (host as LiveHost).__feybonScreenCanvas = undefined;
		}
		const allow = [...new Set(opts?.webOrigins ?? [])].sort();
		const { palette, mode: docMode } = currentPaletteMode(paletteOverride);
		const mode = modeOverride ?? docMode;
		// Perf-overlay timing: whole edit→paint span starts here (includes the
		// usually-warm theme ensure below); per-stage deltas are taken inline.
		// An unmeasured retry keeps the failed render's start, so the overlay counts the measuring wait too.
		const tStart = opts?.unmeasured?.tStart ?? performance.now();
		// Consume the coalesce count DeckPreview stamped on the host for this render
		// (edits collapsed by the debounce), synchronously here so it's bound to THIS
		// render. Reset to 1 so a follow-up palette/rising-edge render (which doesn't
		// go through the debounce) correctly reports "no coalescing".
		const liveHost = host as LiveHost;
		// This render's turn on the host. The restyle path waits for a sheet to load; a newer render that
		// starts meanwhile must win, so the older one checks this after its wait and stands down.
		const renderGen = (liveHost.__feybonRenderGen = (liveHost.__feybonRenderGen ?? 0) + 1);
		// WHICH STEP THE NEWEST RENDER IS WAITING ON, on the host as `data-feybon-gate="<step>"`, the way
		// `data-feybon-bake` carries the bake's outcome. A first render that stalled after the engine loaded showed no frame, no
		// sample and no alert for 150 s on an iPad simulator (followups.d/3368-p1, run 46081960658). Write-only.
		// The step is a number, to keep the Studio's eager bundle under its ceiling; RENDER_GATE_STEPS in
		// docs/scripts/ios-safari/panes-probe.js names them: 0 theme (the deck's CSS and KaTeX faces), 1 engine render (with
		// the pane-run chunk), 2 split (the splitter, measured-split and split-page-pick chunks), 3 image chunks (remote-ref,
		// image-size-memo, preview-image-scale, then stamping the sizes), 4 frame load, 5 sheet load, 6 done, 7 stood down
		// (disposed, or a newer render owns the frame), 8 failed (an engine or authoring error, or a throw).
		// Only the newest render writes it, so a stalled render that settles late cannot hide a newer one's step. A render
		// that returns before step 0 (no engine yet, already disposed) writes nothing. A gate short of done long after
		// frame-scheduler.ts's 4 s watchdog is a render that never settled: the scheduler has cleared its guard, and with no
		// new edit nothing renders again.
		const markGate = (step: number) => liveHost.__feybonRenderGen === renderGen && host.setAttribute('data-feybon-gate', step as unknown as string); // setAttribute stringifies; `'' +` cost the budget's last bytes
		// Step 0 lands as this render takes its turn, before the synchronous theme setup below: a throw there must not leave
		// an older render's step on the host, which this render's turn has already shut out.
		markGate(0);
		// A render stands down only once a NEWER one OWNS the frame, never merely because a newer one has started:
		// that one may still fail (bad Markdown mid-typing, an engine error) before it does anything, and an older
		// render that had already swapped the sheet would then leave the new sheet under the old body. A render
		// takes ownership when it asks for a sheet and when it writes. The first stops an older render swapping the
		// sheet out from under a newer one that is waiting on its own (the swap would drop the newer render's link,
		// which then never loads, and the slide would write under the wrong sheet); the second stops it overwriting
		// a slide that already landed.
		const newerOwns = () => (liveHost.__feybonOwnerGen ?? 0) > renderGen;
		const claim = () => {
			liveHost.__feybonOwnerGen = Math.max(liveHost.__feybonOwnerGen ?? 0, renderGen);
		};
		const coalesced = opts?.unmeasured?.coalesced ?? liveHost.__feybonCoalesce ?? 1;
		liveHost.__feybonCoalesce = 1;
		// The perf overlay's SOURCE-BYTES figure means "how much markdown produced the slide on
		// screen". Under deck context `markdown` is the whole deck, so reporting its length would
		// silently redefine the number (a 40× jump that reads as a content explosion, not as a
		// changed denominator). Report the SHOWN slide's bytes; `slideMarkdown` is that slide.
		const shownBytes = opts?.slideMarkdown?.length ?? markdown.length;
		// The deck as its READERS scan it: a phone photo's base64 is a short stand-in, so the checks below (math, the shown
		// slide's position, the deck-derived facts) ask what the deck says without walking megabytes of picture
		// (src/lib/payload-elision.ts). Lines and slides stay where they are. The render itself takes `markdown`.
		const scan = analysisText(markdown);
		// A plugin's faces (the math plugin's 20) are stripped from the registered theme until a source actually uses
		// the plugin (2026-08-17 loading audit §9.6). Gate on each plugin's own answer with code skipped (the
		// `usedOutsideCode` query, plugin-use.ts): math inside a code span or fence never renders, and counting it loaded
		// the faces and re-registered feybon.css before the welcome deck's first slide (Studio performance audit, PR
		// #2868). AWAIT it as part of themeReady so the first slide that uses the plugin already has its faces — no
		// fallback-font flash.
		const facedUsed = pluginsUsed(scan, FACED_PLUGINS, { outsideCode: true });
		const facesReady = facedUsed.length ? themes.ensurePluginFaces(facedUsed) : Promise.resolve();
		// THE PRECOMPOSED PREVIEW SHEET (#3644): the focused preview of a deck in a shipped palette (light or dark, no
		// saved theme, no plugin faces to add) renders from a build-composed sheet instead of
		// fetching, registering and composing feybon.css plus the palette. The engine decides whether the
		// deck qualifies (lib/engine/index.js); a render it declines runs again the normal way below.
		// Only while neither theme is registered: after that the engine declines the sheet, and asking would
		// cost a wasted render each time (checker on #3645).
		// Author CSS (`extraCss`: saved layouts, a finish, the photo and code stamps) does not bar it: it is
		// appended after the theme as its own sheet and never changes the theme CSS the engine composes, so a deck
		// with one photo or one code block keeps the fast path (measured on the full-profile harness, #3645).
		const primary = !!(opts?.focused && hasPreparedSheet(palette) && !extra && sheetFits(markdown, facedUsed) && !PG.hasTheme('feybon') && !PG.hasTheme(palette) && !PG.hasTheme(`${palette}-dark`));
		const ensureTheme = () => extra
			? themes.ensureBase().then(() => {
					// ALWAYS (re-)register — addThemes overwrites by name, so an edited
					// theme re-saved under the same name takes effect immediately. A
					// hasTheme() guard would silently keep rendering the stale CSS.
					PG.addThemes([{ name: extra.name, css: extra.css }]);
				})
			: themes.ensure(palette, mode);
		const preparedReady = primary
			? (preparedRenderers[`${palette} ${mode}`] ??= sheetModule()
					.then((m) => m.previewRenderer(themeBase, palette, (src: string, o: Parameters<typeof renderMarkdown>[3]) => renderMarkdown(PG, src, preparedThemeFor(palette, mode), o), ensureTheme))
					.then((render) => {
						// The palette's own files, fetched and not registered: the reading view and the exports read them, and offline
						// they come from the cache a fetch leaves (studio-warm.ts fetches the base and Cuoio). The composed path fetched
						// them as it registered them.
						if (render && palette !== PREPARED_PREVIEW_PALETTE) for (const n of new Set([...themeChain(palette, THEME_EDGES), preparedThemeFor(palette, mode)])) void themes.fetch(n).catch(() => {});
						return render;
					})
					.catch(() => undefined))
			: undefined;
		return Promise.all([primary ? undefined : ensureTheme(), facesReady, preparedReady])
			.then(async ([, , prepared]) => {
				if (primary && !prepared) await ensureTheme();
				// Bail if the host was disposed/detached while the theme fetch was in
				// flight — don't spend an engine render on a torn-down preview.
				if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
				const theme = extra ? extra.name : mode === 'dark' && PG.hasTheme(palette + '-dark') ? palette + '-dark' : palette;
				const renderWithTheme: (source: string, o: Parameters<typeof renderMarkdown>[3]) => ReturnType<typeof renderMarkdown> = prepared || ((source, o) => renderMarkdown(PG, source, theme, o));
				let out: { html: string; css: string; width?: number; height?: number; stats?: RenderStats };
				let engineMs = 0;
				// GATE the whole-deck render on whether this deck actually needs one (see
				// needsDeckContext). When it does not, render the shown slide ALONE — the
				// pre-deck-context cost, for a deck whose deck-scoped facts are all absent anyway.
				// This is the SINGLE decision point, so no call site has to know about it, and it also
				// removes the double render the misalignment fallback used to pay: a deck that needs no
				// context never renders the deck, so it can never fall back from one.
				// Divert to the slice ONLY when there is a slice to render and the deck contributes
				// nothing. A caller that passes `slideIndex` without `slideMarkdown` has no slice to
				// fall back to, so it keeps the deck render and the narrowing it asked for.
				const canDivert = typeof opts?.slideIndex === 'number' && !!opts.slideMarkdown;
				const wantsContext = typeof opts?.slideIndex === 'number' && (!canDivert || needsDeckContext(scan));
				const renderSource = wantsContext || !canDivert ? markdown : (opts?.slideMarkdown as string);
				// SUPPLIED DECK POSITION for the slice path. When we render the shown slide alone,
				// the engine would number it "1 of 1" — so hand it the position the caller already
				// knows. This is what lets `paginate` stop forcing a whole-deck parse.
				//
				// Only on the slice path: a whole-deck render counts for itself and is right, and
				// supplying an offset there would shift EVERY section (slide 1 numbered as 4).
				// Supplied ONLY when the caller's indices are provably engine section indices
				// (positionIsTrustworthy). Otherwise omit it and let the slide number itself 1 of 1 —
				// the honest fallback, never a plausible wrong number.
				// LAZY, and the laziness is load-bearing — but the price tag on it was wrong for three
				// months, so read the number before reasoning from it. `supplyablePosition` does NOT run
				// "two regex sweeps over the deck", which is what this comment used to say and what was
				// true when it was written (2026-08-02, #1298). #1433 (2026-08-05) replaced the caller-side
				// splitters with the engine's own parser, so `positionIsTrustworthy` and `deckSectionFor`
				// now cost THREE whole-deck `md.block.parse` passes between them — and the old "~0.14ms /
				// ~0.31ms" survived that change, describing code that no longer existed.
				//
				// Re-measured (Node, 1× CPU, p50 of 60 renders, each on a freshly-edited deck string so
				// every render starts cold the way a keystroke does — `.scratch/residual-breakdown.mjs`):
				// the whole per-render deck-scan bundle (this call + the route gate + `sourceHasMath`)
				// costs 0.27ms on the perf spec's 40-slide PROSE deck and 1.87ms on its 40-slide GALLERY
				// deck — roughly 1.1ms and 7.5ms at the 4× throttle the perf spec runs under. The gallery
				// figure is ~6× what this comment claimed, and it is the largest single item left between
				// the preview's TOTAL p50 and its pre-deck-context baseline. Sized, attributed and left
				// standing in engineering/decisions/2026-07-30-preview-deck-context-and-render-cost.md
				// (Amendment 6), which also names the route that would close it.
				//
				// Computing it eagerly for both routes paid
				// that on every keystroke of every deck already taking the slow path, to produce a value
				// only the diagnostic's compare closure reads, and only on a button press. So the slice
				// route computes it directly (the short-circuit it always had) and the counterfactual
				// asks for it when someone actually presses the button.
				// THROUGH A SPLIT PANES SLIDE (pane-pages.ts). The caller counts SOURCE slides; the engine
				// renders a split panes slide as one slide per pane, so after one, source slide k is not
				// section k. `paneCounts` maps the one to the other: the shown slide's first section is
				// `renderedBase`, the deck renders `renderedTotal`, and a split slide shows ONE of its
				// `paneRun` pages — the one navigation asked for, else the caret's, else the one shown.
				// The arithmetic lives in ./pane-run, loaded only for a host that hands over a map.
				markGate(1);
				const paneMod = opts?.paneCounts ? await import('../lib/pane-run') : null;
				const run = paneMod?.paneRunFor(opts ?? {}, splitPageByHost.get(host));
				const paneCounts = run?.paneCounts;
				const paneRun = run?.paneRun ?? 1;
				const renderedBase = run?.renderedBase ?? opts?.slideIndex ?? 0;
				const renderedTotal = run ? run.renderedTotal : opts?.slideCount;
				const panePage = run?.panePage ?? 0;
				const slicePage = renderSource !== markdown ? supplyablePosition(scan, opts?.slideIndex, opts?.slideCount, paneCounts) : undefined;
				// `sample:<name>` images resolve into the staged lib/samples/ copy (./samples-base.ts),
				// and a bare relative ref resolves against the same folder. Hoisted out of the try
				// below so the deck-context fallback render can reuse it.
				const samplesBase = samplesBaseFor(themeBase);
				try {
					const tEngine = performance.now();
					// Reuse the last whole-deck render when every input is identical — a navigation
					// or a sibling overview tile (see the deckMemo note above). Copied out, never
					// handed over, because the narrowing step below mutates `out.html`.
					//
					// GATED ON DECK CONTEXT, and that gate is load-bearing rather than an optimization.
					// The memo exists for one problem: the same deck re-parsed because only the shown
					// index changed. A host WITHOUT deck context (a landing island, a layout
					// specimen) renders a standalone slide once and never repeats it, so memoizing it
					// buys nothing and costs an entry — and, because the memo is module state, it would
					// silently couple every such host (and every test of them) to whatever rendered
					// last. Narrowing the gate keeps the shared state confined to the callers that
					// actually benefit from it.
					// The position is part of the key: two BYTE-IDENTICAL slides at different
					// deck positions render differently now (they print different numbers), so a
					// key over source alone would serve slide 7 the number it cached for slide 3.
					// PLUGIN ADMISSION IS DECK-WIDE (spec/FPM.md §3.2.1): a `diagram` slide anywhere loads
					// Mermaid for every slide. A slide rendered alone would admit on itself, so under a host
					// that narrowed its default set it hands the slice the WHOLE deck's answer. `undefined` on
					// the shipped default set, where every plugin loads. Both are part of the key, with the
					// bundle's own default set, so a change of either never serves a stale render.
					const slicePlugins = renderSource !== markdown ? (PG.pluginAdmission?.(markdown) ?? undefined) : undefined;
					const pluginKey = `${PG.pluginDefaultsKey?.() ?? '*'}:${slicePlugins ? slicePlugins.join(',') : ''}`;
					// A render that will not be split (no caret: Present, the slide overview) draws a phone chart with its key
					// insight beside it (`measured: false`, render-engine.ts), so it never shares a cached render with the
					// editor preview of the same slide, which is drawn for the page the insight leaves.
					// The unmeasured retry (a failed measured split) draws as Present does, so it shares Present's cache entry.
					const measuredKey = typeof opts?.caretText === 'string' && !opts?.unmeasured ? 'm' : 'u';
					const key = typeof opts?.slideIndex === 'number'
						? `${memoKey(renderSource, theme, mode, extraCss || '', extra?.css || '')}|${pluginKey}|${measuredKey}|${samplesBase}|${slicePage ? `${slicePage.offset}/${slicePage.total ?? ''}/${slicePage.at ?? ''}:${slicePage.of ?? ''}/${slicePage.deckSection ? `${slicePage.deckSection.index}of${slicePage.deckSection.total}` : ''}` : ''}`
						: null;
					// Two caches, because the two paths cache different things: the whole-deck memo
					// holds ONE un-narrowed deck render, the slice cache holds up to 24 single
					// slides. A slice render never populates the deck memo and vice versa.
					// The inputs the key only HASHED, carried so a hit can be confirmed rather than
					// assumed — see KeyInputs. Built once; both caches take the same three.
					const keyInputs: KeyInputs = { source: renderSource, extraCss: extraCss || '', extraThemeCss: extra?.css || '' };
					const sliceHit = key !== null && slicePage ? sliceCacheGet(key, keyInputs) : undefined;
					const deckHit = key !== null && !slicePage ? deckMemoGet(key, keyInputs) : undefined;
					if (sliceHit) {
						out = { ...sliceHit };
						engineMs = performance.now() - tEngine;
					} else if (deckHit) {
						out = { ...deckHit };
						engineMs = performance.now() - tEngine; // the real (near-zero) cost
					} else {
						// Ask the engine for its per-stage breakdown ONLY while the overlay is
						// subscribed — otherwise it collects nothing (off = free).
						out = await renderWithTheme(renderSource, { baseUrl: samplesBase, samplesUrl: samplesBase, stats: hasRenderListeners(), page: slicePage, codeStatus: true, codeApproval: extraCss || '', stablePaneSheet: true, ...(slicePlugins ? { pluginDefaults: slicePlugins } : {}), ...(measuredKey === 'm' ? {} : { measured: false }) });
						engineMs = performance.now() - tEngine;
						// Store the UN-narrowed render; the copy keeps the memo immune to the
						// mutation below and to any caller that edits what it received. Only a
						// deck-context render populates it (`key !== null`) — see the gate above.
						// …unless a plugin's data (icon drawings) had not arrived: that render is a
						// placeholder, and memoizing it would serve it until the next edit.
						if (key !== null && !pluginDataMissing(renderSource)) {
							const snapshot = { html: out.html, css: out.css, width: out.width, height: out.height };
							// A slice render goes in the LRU; a whole-deck render in the single memo.
							if (slicePage) sliceCachePut(key, keyInputs, snapshot);
							else deckMemo = { key, inputs: keyInputs, out: snapshot };
						}
					}
					// engineMs brackets the WHOLE renderMarkdown call, which also does the
					// math prescan + (cold) KaTeX load before the engine's own render. Fold
					// that gap into an `other` bucket so the breakdown reconciles to
					// engineMs — otherwise the bars silently under-sum the headline and
					// point a perf-debugging user at the wrong stage.
					if (out.stats) {
						const s = out.stats;
						s.otherMs = Math.max(0, engineMs - (s.parseMs + s.transformsMs + s.assembleMs + s.cssMs));
						// Deck context (item 2): count chart-layout sections + mermaid fences
						// in the output, detect math from the source. Chart slides carry their
						// layout class (piechart/gantt/…) on the <section> in the engine HTML
						// string; the `chart-frame` marker is added at RUNTIME (applyToDom) and
						// isn't in the string yet — so we match the layout class, not the marker.
						// This alternation MIRRORS `LAYOUTS` in
						// lib/plugins/chart-family/shared/chart-registry.generated.js (all 14
						// layouts) — keep it in sync when a chart is added. It was written against
						// the old hand-written `CHART_LAYOUTS` and had already drifted: it was
						// missing `matrix-grid`, so `stats.charts` under-counted any deck using
						// one. NOTHING READS `stats.charts` TODAY — it is populated here and
						// declared on RenderStats, and no surface consumes it — so the drift was
						// latent rather than visible, and this is a correctness fix to a field
						// that is wrong the moment something does read it. The list is now
						// GENERATED from the manifests, so the durable fix is to import it here
						// rather than mirror it — blocked only on the generated module being CJS
						// while this bundle is ESM (tracked in
						// engineering/decisions/2026-09-01-manifest-driven-chart-dispatch.md).
						// Overflow is read from the live frame after it settles (below) — 0 here
						// as a placeholder.
						s.charts = (out.html.match(/<section\b[^>]*\sclass="[^"]*\b(?:bar|bullet|line|scatter|slope|stacked-bar|waterfall|tower|risk-matrix|histogram|ep-curve|progress|timeline-list|piechart|gantt|kanban|radar|hub-spoke|quadrant|state-chart|flowchart|funnel|map|journey|word-cloud|roadmap|matrix-grid|heatmap)\b/g) || []).length;
						// Diagram fences a runtime draws (Mermaid's), by the plugin registry's fence names.
						s.drawn = drawnFenceCount(out.html);
						// Match the render's OWN library gate exactly — renderMarkdown (render-engine.ts) loads a
						// plugin's browser library when the plugin's `detect` is true on the UN-stripped source, and
						// that cold-load cost lands in `other`. Using the same gate makes the "math" chip mean
						// precisely "this render triggered a library load"; stripping code here would hide a use whose
						// cost the render still paid (e.g. a `$…$` inside a code fence).
						s.math = pluginLibrariesFor(scan).length > 0;
						s.overflow = 0;
					}
				} catch (e) {
					console.error('single-slide render failed', e);
					return { ok: false, slides: 0, error: String((e as Error)?.message || e), chunkLoad: isChunkLoadError(e) };
				}
				// dispose()/unmount may have landed during the (awaited) engine render.
				// Bail BEFORE any DOM mutation or observer/scaleTargets registration below,
				// so a settling render can't re-root a host dispose() just released.
				if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
				// DECK-CONTEXT RENDER — narrow a whole-deck render to the one shown section, so the
				// slide carries the page number the engine computed against the REAL deck. Done here,
				// before the section count / sanitize / signature work below, so every downstream step
				// (and the reported `slides`) sees exactly the one-section document it saw before this
				// option existed. The engine `stats` above deliberately still describe the WHOLE render
				// — that is the work the engine actually did, and what its timing covers.
				// Narrowing only applies when we actually rendered the deck.
				// Set when a whole-deck render could not be narrowed and fell back to a lone slice.
				// The route the DIAGNOSTIC reports has to be the one that produced the pixels, not the
				// one the gate intended: on a 1→N deck the gate says "whole deck" and the author is
				// looking at a slice.
				let fellBackToSlice = false;
				// Whether the frame now holds one page of a split panes slide, as the map said it
				// would: set only where a narrowing through the map actually succeeded. A map the
				// render disagrees with (a deck the map misread) reports no run, so the pill cannot
				// promise a second page the frame does not have.
				let paneShown = false;
				if (wantsContext && typeof opts?.slideIndex === 'number') {
					const narrowed = narrowToSlide(out.html, renderedBase + panePage, renderedTotal, markdown);
					if (narrowed !== null) {
						out.html = narrowed;
						paneShown = paneRun > 1;
					}
					else if (opts.slideMarkdown) {
						fellBackToSlice = true;
						// The engine's sections do not correspond 1:1 to the caller's slides (a
						// `split: headings` expansion, or a separator the two splitters
						// disagree about), so an index cannot identify the shown slide. Re-render that
						// slide ALONE: the right content, honestly numbered 1 of 1, which is exactly
						// what this surface did before deck context existed. One extra engine call on
						// an uncommon deck shape, and only for as long as the deck stays that shape.
						const alonePlugins = PG.pluginAdmission?.(markdown) ?? undefined;
						const alone = await renderWithTheme(opts.slideMarkdown, { baseUrl: samplesBase, samplesUrl: samplesBase, codeApproval: extraCss || '', ...(alonePlugins ? { pluginDefaults: alonePlugins } : {}) });
						if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
						// Swap only the HTML: theme CSS and `@size` geometry are identical (same theme,
						// same front matter), and keeping the first render's `stats` keeps the perf
						// overlay describing the work that was actually done.
						out = { ...out, html: alone.html };
					}
					// No fallback markdown supplied → show the whole render rather than nothing. Only
					// reachable from a caller that passed slideIndex without slideMarkdown.
				}

				// THE FRAME HOLDS ONE SLIDE — enforced here, after EVERY route, because more
				// than one route can put more than one section in it (#1551).
				//
				// The reported failure was silent content destruction: paste a deck carrying its
				// own `---` front-matter block below an existing one, and the chunk the caller
				// believes is one slide renders as two. Both were written into a frame whose CSS
				// and scale transform assume exactly one, so the second — the author's actual
				// content — sat below the fold and never painted, with rail, page number and
				// chunk all agreeing with each other and disagreeing with the render.
				//
				// WHY IT SITS HERE AND NOT IN THE FALLBACK. The obvious home is the
				// `narrowToSlide === null` branch, since that is the route the bug report walks.
				// It is the wrong home: `wantsContext` is false whenever the deck does NOT need
				// deck context (line ~821), and then `renderSource` is `slideMarkdown` outright —
				// the engine renders the lone chunk and nothing above is entered at all.
				//
				// NARROW, DO NOT REFUSE. A first cut returned `ok:false` here, and that was a
				// regression far worse than the bug: a chunk rendering as N sections is USUALLY
				// legitimate, not an authoring mistake. `split: headings` is the ENGINE DEFAULT
				// while the Studio's chunker models only `hr` separators, so a deck written in
				// the outline style — `# Title` then two `##`, no `---` anywhere — is ONE chunk to
				// the caller and THREE sections to the engine. Refusing painted an error card over
				// the most ordinary deck shape there is; `glossary: auto` (which appends a slide to
				// every slice render) and `_focusSteps` did the same until it stopped cloning (2026-11-09). Measured across the committed
				// corpus that was 3 decks / 8 slides, and the corpus understates it because
				// committed decks happen to use explicit separators.
				//
				// So take the FIRST section, which is the one the caller's index names on the slice
				// path and the one that painted before this guard existed. That keeps the frame's
				// contract without inventing a failure, and it is strictly better than the old
				// behavior: same visible slide, minus the stacked siblings underneath it.
				//
				// Refuse ONLY when the sections cannot be told apart: a `<section>` that never
				// closes, which a browser runs to the end of the document. There the first section
				// is not knowable, so guessing would re-open the "confident and wrong" failure the
				// alignment guard above exists to prevent. Balanced nesting is NOT refused any more:
				// `sectionsOf` is the engine's depth-aware walker, so a slide holding a hand-authored
				// `<section>` is one top-level section, whatever case its tags are written in.
				//
				// Every count here reads past comments, `<style>`/`<script>` text and attribute
				// values (`scanTags`). A raw `/<section\b/g` tally counted the string inside an HTML
				// comment, so `<!-- <section> -->` in author content scored 2 against 1 real
				// section and refused a perfectly good slide. That tally survived here after this
				// note was written, and the Studio route painted the refusal on exactly that deck.
				//
				// Gated on `slideMarkdown` so the one deliberate exception survives: a caller that
				// passes `slideIndex` WITHOUT it has explicitly asked for the whole render.
				if (typeof opts?.slideIndex === 'number' && opts?.slideMarkdown) {
					const framed = sectionsOf(out.html);
					const opens = sectionOpenCount(out.html);
					// Walkable unless a section never closes: the walk is depth-aware, so a slide
					// holding a balanced hand-authored `<section>` is still one top-level section.
					const walkable = unclosedSectionAt(out.html) < 0;
					if (walkable && framed.length > 1) {
						// Walkable: keep the first section and drop its siblings, preserving the
						// wrapper/inter-section text exactly as `narrowToSlide` does.
						// A split panes slide rendered alone is its `paneRun` pages: keep the one asked for.
						const keep = paneRun > 1 && framed.length === paneRun ? panePage : 0;
						if (paneRun > 1 && framed.length === paneRun) paneShown = true;
						const narrowed = narrowToSlide(out.html, keep, framed.length);
						if (narrowed !== null) out.html = narrowed;
					} else if (!walkable && opens > 1) {
						// Unwalkable AND multi-section: we cannot say which markup is slide one, and
						// stacking it is the defect. Fail closed, visibly.
						return {
							ok: false,
							slides: opens,
							error:
								'this slide renders as more than one slide and its markup cannot be told apart ' +
								'(nested or unbalanced `<section>`), so the preview cannot show it as a single slide',
						};
					}
				}
				// A SPLIT SLIDE SHOWS THE PAGE THE CARET IS ON (the owner's pick of three, 2026-09-24).
				// At portrait/square the export cuts a multi-row slide into cover → one page per row →
				// closing (lib/engine/structural-split.js). The frame still holds ONE page, so the #1551
				// contract above is untouched: split the one authored section, pick the page holding
				// the caret line (split-page-pick.ts), narrow back to that page. The slide is stamped
				// with its real position in the viewed set, so the run reads 2 · 2.2 · 2.3 like the PDF.
				// A no-op at landscape, for an unsplit slide, and on a bundle without the preprocessor.
				// OPT-IN BY CARET: only a host that follows a caret passes `caretText` (the Studio editor
				// preview). Present and the slide-overview tiles also render with a `slideIndex` and have
				// no caret; splitting there showed only a split slide's cover, the rows unreachable, on
				// the audience's surface. They keep the whole slide, as before.
				let splitPage: RenderStatus['page'];
				let canSplit = false;
				if (paneShown && typeof opts?.slideIndex === 'number') {
					// A SPLIT PANES SLIDE is a run of pages too, reported the same way so the host's
					// ‹ › verbs step through it and its pill reads "5 · 2 of 2". The frame already holds
					// the one page (both routes narrowed above). The structural split below does not
					// run on it: a pane page that would paginate AGAIN at this size is a run inside a
					// run, which the frame's one-page contract cannot show; the PDF still paginates it.
					canSplit = true;
					splitPageByHost.set(host, { deck: opts.deckId ?? '', slide: opts.slideIndex, page: panePage });
					if (paneMod && run) splitPage = paneMod.panePageReport(out.html, run);
				} else if (PG.splitForPreview && typeof opts?.slideIndex === 'number' && opts?.slideMarkdown && typeof opts?.caretText === 'string') {
					// `firstSlide` is the shown slide's RENDERED number: after a split panes slide it is
					// one past the source index, and the run's stamps must read as the PDF does.
					const splitOpts = { firstSlide: renderedBase + 1 };
					const slideSource = opts.slideMarkdown;
					// The engine loads its splitter on demand: `splitReady` returns nothing at landscape, so only a real load waits.
					// Bounded: a load that never settles shows this slide unsplit, never a preview held on its placeholder.
					const splitLoad = PG.splitReady?.(out.width, out.height);
					markGate(2);
					if (splitLoad) await withinMs(splitLoad, LAZY_LOAD_MS);
					let r = PG.splitForPreview(out.html, slideSource, out.width, out.height, splitOpts);
					// THE MEASURED SPLIT (`fit: pack`, 2026-10-28-fit-everywhere-model.md §16): the same
					// measure, plan and verify the CLI runs, in a hidden frame built as this one is, with the
					// §11 memory so a slide does not re-split as the author types. Only a slide the
					// structural split cuts can need it; the module loads on the first such slide. A failed
					// load, or a frame that cannot be measured, keeps today's split.
					// A slide the structural split does not cut calls off the host's pending pause measurement
					// for the slide shown before it, once the lazy module has loaded; `previewPlan` (§17) does
					// both, and builds the layout key, the frame size and the callbacks from these raw values.
					// A chart or diagram slide the structural split leaves whole can still give its key insight a page of its own
					// under the measured split (fit-measure.js `insightCrowds`), as the PDF does; measure it too (checker,
					// 2026-11-22: the preview kept the insight on the slide while the export moved it).
					// The unmeasured retry never measures: it is what this slide shows when measuring failed.
					const mayMeasure = !opts.unmeasured && (r.changed > 0 || (r.applies === true && PG.codaMayMove?.(r.html) === true));
					const ms = mayMeasure
						? ((await withinMs(import('../lib/measured-split'), LAZY_LOAD_MS).catch((e) => {
								console.warn('feybon: the measured split did not load; keeping the structural split', e);
								return null;
							})) ?? null)
						: opts.unmeasured
							? null
							: measuredSplitModule;
					// A slide that wanted the measured split and did not get it (the module did not load, or the measure
					// failed or timed out) was drawn for the measured pages: each chart sized for the room its key insight
					// would leave (`data-coda-moves`), while the structural split keeps the insight on the slide. Draw it
					// again for the room the insight takes, as the Playground does (playground-engine.ts) and the CLI
					// never needs to (checker, 2026-11-27). A module that did not load cannot say whether the deck
					// wanted it, so it counts as wanted, as the Playground counts it.
					let measuredFailed = mayMeasure && !ms;
					if (ms) {
						measuredSplitModule = ms;
						const measured = await ms.previewPlan({
							host,
							opts,
							changed: mayMeasure ? Math.max(1, r.changed) : 0,
							out,
							pg: PG,
							first: splitOpts.firstSlide,
							mode,
							drawn,
							extraCss,
							hash: hashString,
							box: [DEFAULT_W, DEFAULT_H],
							doc: srcdoc,
							runtimeUrl,
							scriptNonce: PREVIEW_SCRIPT_NONCE,
							alive: () => !disposed && host.isConnected,
						});
						if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
						if (measured) r = measured;
						else if (mayMeasure && ms.measuredSplitWanted(slideSource)) measuredFailed = true;
					}
					if (measuredFailed) {
						// The retry re-enters with a fresh turn, so `newerOwns` alone would let it paint over a newer render of
						// this host (checker, 2026-11-27): stand down if one has started. DeckPreview never overlaps two renders on
						// one host (its scheduler awaits each render), so there this never fires: a slow slide paints, then the
						// queued render of the slide the author moved to follows. It guards a host that calls renderInto unqueued.
						if (newerOwns() || liveHost.__feybonRenderGen !== renderGen) return { ok: false, slides: 0, error: 'renderer disposed' };
						return renderInto(host, entryMarkdown, drawn, paletteOverride, extra, modeOverride, extraCss, { ...entryOpts, unmeasured: { tStart, coalesced } });
					}
					canSplit = r.applies === true;
					if (r.changed) {
						const pages = sectionsOf(r.html);
						const prev = splitPageByHost.get(host);
						const current = prev && prev.slide === opts.slideIndex && prev.deck === (opts.deckId ?? '') ? prev.page : 0;
						// Loaded on the first split slide, not with the route: most decks are landscape and
						// never split, and the Studio's eager bundle is budgeted (docs/route-budget.json).
						// A failed fetch (offline, or a deploy that rotated the chunk) keeps the whole slide.
						// An explicit page from the host's navigation needs no picker at all.
						const asked = typeof opts.pageIndex === 'number' && Number.isFinite(opts.pageIndex) ? opts.pageIndex : typeof opts.pageIndex === 'number' ? pages.length - 1 : null;
						const pick = asked === null ? await import('../lib/split-page-pick').then((m) => m.pickSplitPage).catch(() => null) : null;
						if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
						const k = asked !== null ? Math.max(0, Math.min(asked, pages.length - 1)) : pick ? pick(pages, opts.caretText, current) : 0;
						const narrowed = asked !== null || pick ? narrowToSlide(r.html, k, pages.length) : null;
						if (narrowed !== null) {
							out.html = narrowed;
							splitPageByHost.set(host, { deck: opts.deckId ?? '', slide: opts.slideIndex, page: k });
							// The number the frame itself PRINTS (`data-feybon-pagination`), so the pill and the
							// slide cannot disagree — they would on a slide rendered alone (a `split: headings`
							// deck's fallback), whose engine numbering starts at 1.
							const printed = (pages[k].match(/\sdata-feybon-pagination="([^"]+)"/) || [])[1];
							splitPage = { index: k, count: pages.length, label: printed ?? (pages[k].match(/data-feybon-slide="([^"]+)"/) || [])[1] ?? String(k + 1) };
						}
					}
				}
				const preparedAbsoluteCss = (out as { absoluteCss?: string }).absoluteCss;
				// AUTHOR CSS REACHES A PANE. `extraCss` (saved layouts, a saved finish) is appended
				// after the theme as written, so a `section.<layout>` rule styled that layout's
				// slide and skipped a pane of it. Widened here, against the one slide the frame now
				// holds, it gains a `section fey-pane.<layout>` twin for exactly the panes shown
				// (lib/core/pane-css.js, through the engine bundle). A frame with no pane gets it back
				// unchanged, so every other deck's frame signature and bytes stay as they were. The
				// result still reaches the frame only through `styleElementText` (HARD RULE #22).
				// THE DECK'S OWN `style:` (engineering/decisions/2026-12-22-positional-css.md §3b) rides first in the same
				// element, so the order is the CLI's: engine sheet, theme, `style:`, then the Studio's saved CSS. It is the
				// export's text (`exportGlobalCss`, through the engine bundle), already widened to this frame's panes; in-slide
				// `<style>` tags never reach it. A deck with no `style:` gets '' and keeps its bytes. One value, `authorCss`,
				// feeds every reader below (the web-reference check, the frame signature, the restyle path, the bake), so a
				// cache that holds the sheet keys on its text. A new name, not a write to `extraCss`: the closures above re-enter
				// renderInto with the caller's own `extraCss`, which must not arrive already widened or carrying the deck's sheet.
				const shownExtraCss = extraCss && PG.widenPaneCss ? PG.widenPaneCss(extraCss, out.html) : extraCss || '';
				// Scoped, because this frame holds the scoped engine sheet: the author's rules then rank against the theme's as they
				// do against the CLI's flat sheet (lib/export/author-css.js `deckStyleCss`).
				// A SLICE WHOSE PLACE IS NOT KNOWN (no trustworthy position, or the deck render fell back to the slide alone) numbers
				// itself 1 of 1, so the engine stamps it with the place classes of a deck's first and last slide, and a rule
				// written for the cover would land on it (the #4485 red team). It keeps no place class: a positional rule then
				// misses the slide rather than hit the wrong one, the same honest fallback as its page number.
				if (renderSource !== markdown ? !slicePage : fellBackToSlice) out.html = withoutPlaceClasses(out.html);
				const deckCss = PG.deckStyleCss?.(markdown, out.html, { scoped: true }) ?? '';
				const authorCss = deckCss ? DECK_STYLE_MARK + deckCss + (shownExtraCss ? '\n' + authorStyleContent(shownExtraCss) : '') : shownExtraCss;
				// PREVIEW FIDELITY report — free, and only while the overlay is subscribed.
				// Everything published here was already computed to make the render happen: which
				// path this deck took, which registry facts forced it, and what position (if any) was
				// trusted enough to supply. The EXPENSIVE half — actually rendering both ways and
				// diffing them — hangs off `compare()`, which the overlay calls on a button press.
				// Running it per keystroke would reintroduce exactly the whole-deck cost this
				// machinery exists to remove.
				// OPT-IN, and deliberately fail-closed. Three surfaces drive this renderer with a
				// `slideIndex` — the editor preview, the Present overlay, and EVERY VISIBLE TILE of the
				// slide-overview grid — and the findings store is one module-level slot. Publishing from
				// all of them meant opening the overview re-pointed the panel at whichever tile rendered
				// last, and it kept describing that tile after the modal closed: a confident, wrong,
				// actionable readout about a slide the author is not looking at. The generation token
				// prevents that ACROSS TIME; it does nothing across HOSTS.
				//
				// A host must now say it is the focused preview. An unmarked host renders exactly as
				// before and simply does not publish, so the failure mode of forgetting the flag is a
				// silent panel — visible and honest — rather than a lie.
				if (hasFidelityListeners() && opts?.focused && typeof opts?.slideIndex === 'number') {
					const slideIndex = opts.slideIndex;
					const slideMarkdown = opts.slideMarkdown;
					const slideCount = opts.slideCount;
					// The ROUTE THAT PAINTED THE SLIDE, not the one the gate asked for — see fellBackToSlice.
					const painted = wantsContext && !fellBackToSlice ? 'whole-deck' : 'slice';
					recordFidelity({
						slideIndex,
						path: painted,
						facts: painted === 'whole-deck' ? deckDerivedFactsFor(scan) : [],
						page: painted === 'slice' ? slicePage : undefined,
						// A slice with NO supplied position numbered itself 1 of 1 — honest, but not the
						// deck's truth. Reported on the fallback slice too, which supplies nothing at all.
						positionWithheld: painted === 'slice' && !slicePage,
						at: performance.now(),
						compare: slideMarkdown
							? async () => {
									try {
										// Built ONCE and named, not inlined into the render call, because the
										// classifier below needs the same fact: whether a position was supplied at
										// all is what separates "the fail-closed guard refused" from every other
										// residual, and inferring that from the rendered "1 of 1" pagination
										// mis-attributes a supplied-but-wrong position to a guard that is working.
										const comparePage = supplyablePosition(scan, slideIndex, slideCount, paneCounts);
										const [sliceOut, deckOut] = await Promise.all([
											// The COUNTERFACTUAL fast route, rendered the way the fast route would
											// really render it — including the position it would really supply. Passing
											// the route-gated `slicePage` here meant omitting the position on the
											// whole-deck route, and then reporting the pagination mismatch that caused
											// as a finding, on any deck that paginates.
											renderMarkdown(PG, slideMarkdown, theme, { baseUrl: samplesBase, samplesUrl: samplesBase, page: comparePage, ...(PG.pluginAdmission?.(markdown) ? { pluginDefaults: PG.pluginAdmission(markdown) as string[] } : {}) }),
											renderMarkdown(PG, markdown, theme, { baseUrl: samplesBase, samplesUrl: samplesBase }),
										]);
										// THE SAME ALIGNMENT GUARD narrowToSlide enforces, and for the same reason: an
										// index-based lookup into the deck's sections silently picks a slide the author
										// did not select when a plugin expands 1→N (`split: headings`; `_focusSteps` until 2026-11-09).
										// Without it, on examples/focus.md — 11 authored slides, 14 engine sections —
										// the panel quoted a `_focusSteps` clone of slide 10 and called it slide 11's
										// full-deck render. Fail honestly instead of confidently comparing the wrong pair.
										//
										// MIRRORED IN FULL, both checks. An earlier cut carried only the slideCount
										// comparison and skipped even that when slideCount was absent, so it was a WEAKER
										// copy of the invariant it cited — three days old and already diverging. The raw
										// `<section` tally catches what the count cannot: a nested or author-authored
										// `<section>` makes the non-greedy split mis-pair, so `sections` is the wrong
										// list before any index is applied. (That the invariant now has three copies is
										// the argument for reconciling the two slide splitters, logged in the decision
										// note rather than widened here.)
										const sections = sectionsOf(deckOut.html);
										// Through a split panes slide the shown page is RENDERED section
										// `renderedBase + panePage` of `renderedTotal` (the map above), not the source index.
										const why = alignmentFailure(deckOut.html, sections, renderedTotal, renderedBase + panePage);
										if (why) return { equal: null, why };
										const want = sections[renderedBase + panePage];
										// Hide only what NO shipped repair closes. A wrong page number or rail is
										// precisely what an author turns this on to find, so those stay visible —
										// and the headless sweep now hides them no longer either, because it
										// supplies the same position this compare does. One set, both surfaces.
										const sliced = sectionsOf(sliceOut.html);
										const a = normalizeSection(sliced[paneRun > 1 && sliced.length === paneRun ? panePage : 0] ?? '', RESIDUAL_NEUTRALIZERS);
										const b = normalizeSection(want, RESIDUAL_NEUTRALIZERS);
										if (a === b) return { equal: true };
										// Hand over the WHOLE sections. Cutting a character window here left the panel
										// with a fragment it could not parse into named differences — it reported half an
										// attribute as a wording change. The core does the windowing, but only as its
										// last-resort fallback when nothing more specific explains the difference.
										return { equal: false, cause: classifyDivergence(a, b, { positionRefused: !comparePage }), got: a, want: b };
									} catch (e) {
										return { equal: null, why: String((e as Error)?.message || e) };
									}
								}
							: undefined,
					});
				}
				// Stash the resolved slide box so scaleFrame divides by the right width.
				const geom: Geom = { width: out.width || DEFAULT_W, height: out.height || DEFAULT_H };
				(host as LiveHost).__feybonGeom = geom;
				// Section count — computed here so the onload sample below captures it.
				// The shared walker, not a count of `</section>`: a close tag quoted in a comment is text.
				// A section that never closes still counts: the DOM holds it (see `unclosedSectionAt`).
				const slides = sectionSpansOf(out.html).length + (unclosedSectionAt(out.html) >= 0 ? 1 : 0);

				// PATCH FAST PATH. Everything baked into the srcdoc OUTSIDE the section —
				// the theme <style> (out.css + extra/author CSS) and the runtime <script> —
				// is fingerprinted here. When it's unchanged and a live document already
				// exists, swap ONLY the `.feybon` body: the browser skips re-parsing the
				// ~560KB theme sheet and re-executing the runtime (a ~485ms full-write on a
				// throttled phone → ~2ms), and the resident runtime's observer re-processes
				// the new section. Any change to theme/mode/size/mermaid/author-CSS misses
				// the sig and falls through to a full rewrite so the new <style>/<script>
				// take effect. The single-slide twin of deck-preview.js's renderDeck gate.
				// mermaid is keyed on the PROP (not a content scan like deck-preview's K/M
				// suffix) DELIBERATELY: this path's mermaid <script> injection is itself
				// prop-driven (see srcdoc()), so a constant prop means constant script
				// presence — a mermaid-content edit needs no full write, and the resident
				// runtime re-renders the swapped fence. KaTeX needs no flag either: single
				// -slide never injects a katex <link>; math rides the patch as static HTML.
				// WEB IMAGES (trio follow-up 11): each one the reader has not allowed becomes the drawn
				// placeholder before ANY sink sees the markup, so the write, patch and restyle paths all
				// carry it; the frame's policy refuses the ones a rewrite cannot reach (a `url()`, a
				// Mermaid `img:`). The allowed origins join the policy, so they join the sig too.
				markGate(3);
				const remoteRef = await loadRemoteRef();
				if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
				// Stamp each image slide from what is already known of its photo, before ANY sink writes it,
				// read from the ORIGINAL addresses: the first painted frame is the final layout (./image-size-memo.ts).
				const imageMemo = await loadImageMemo();
				if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
				// Every photo at the size THIS host draws it, never the original (../lib/preview-image-scale.ts):
				// a frame decodes a picture at its full size whatever box it sits in. A hidden host has no
				// box yet, so it takes the slide's own width. Opt-in (the renderer's `scaleImages` option):
				// see SingleSlideOptions for why only a listening host may.
				const imageScale = scaleImages ? await loadImageScale() : null;
				if (disposed || !host.isConnected) return { ok: false, slides: 0, error: 'renderer disposed' };
				const tier = imageScale ? imageScale.tierFor(host.getBoundingClientRect().width || geom.width, window.devicePixelRatio) : 0;
				let html = await imageMemo.stampKnownSizes(out.html, geom, host.querySelector<HTMLIFrameElement>('iframe.live'));
				if (imageScale) html = imageScale.rewrite(html, tier, host, document.baseURI, remoteRef, allow, geom.height / geom.width).html;
				// LAST, over everything above: the reader's web-image choices, the same gate the frame's markup
				// always passed. The site's own origin is not a web image: it serves the `sample:` art.
				const web = remoteRef.blockWebImages(html, remoteRef.withOwnOrigin(allow));
				out = { ...out, html: web.html };
				const warmCopy = imageScale ? (url: string, prose?: boolean) => imageScale.warm(url, tier, document.baseURI, geom.height / geom.width, prose) : undefined;
				const prefetchImages = (fr: HTMLIFrameElement | null | undefined) => imageMemo.prefetch(fr, markdown, remoteRef.withOwnOrigin(allow), remoteRef.webOrigin, warmCopy);
				webAllow = allow;
				// The theme and author CSS reach the frame beside the markup, so their web references
				// count too: the restyle path swaps that <style> without touching <head>.
				webBlocked = [...web.blocked, ...remoteRef.webRefsInCss(authorCss, extra?.css || '')];
				const webImagesBlocked = web.blocked.length;
				// The policy's whole web half, not just the origins: an edit that adds a refused
				// subdomain reference takes that host's wildcard away, and the resident <head> can only
				// change on a full write (lib/core/subresource-csp.mjs `webPolicySig`).
				const webSig = webPolicySig(allow, webBlocked);
				// What decides the pane sheet: the pane classes on the slide (playground/pane-sheet-sig.js). The
				// frame asks the engine for a STABLE sheet (`stablePaneSheet` below), so two pane slides usually
				// compose the same sheet; a change in the classes still takes the restyle path, which swaps the
				// sheet only when its bytes differ (`swapSharedSheet` returns null for the same href) and
				// otherwise just rewrites the style and body in one task. Not in `restyleSig`: nothing about
				// the frame box changes.
				const paneSig = paneLayoutsSig([out.html]);
				const sig = `${theme}|${mode}|${geom.width}x${geom.height}|${drawn ? 'M' : ''}|${hashString(authorCss)}|${hashString(extra?.css || '')}|F:${themes.pluginFacesActive()}|W:${webSig}|P:${paneSig}`;
				// IS THIS RENDER THE SAME SLIDE AS THE LAST ONE, EDITED? The one fact the frame
				// cannot work out for itself, and the one `patchSlideBody` hands the runtime.
				// The answer is derived in the kernel, shared with the Playground's filmstrip
				// host — see lib/core/swap-kind.mjs for why POSITION is not identity, and for
				// the four ways comparing `slideIndex` alone said `in-place` for a navigation.
				//
				// A caller with no `slideIndex` (LayoutStudio, Foundry — they
				// render one specimen, not a deck) gets a `null` key, which is an unknown, which
				// is a reflow. That is the same conservative answer the old `'alone'` sentinel
				// gave those callers; what it never gave was a correct answer for the deck ones.
				const shownSlide = { index: opts?.slideIndex ?? -1, key: deckContextKey(markdown, opts?.slideIndex, opts?.deckId) };
				// Reading and STAMPING are separate on purpose. The old closure did both, so a
				// second call in the same render (the patch path falling through to the restyle
				// path) compared the identity against itself and always said `in-place`.
				// `__feybonShownGen` names the render whose document the frame now holds, so a reader of the host (the startup probe,
				// docs/scripts/startup-probe.mjs) can tell the newest render's slide from an older one still on screen (#3644 E1).
				const stampShownSlide = () => { (host as LiveHost).__feybonShownSlide = shownSlide; (host as LiveHost).__feybonShownGen = renderGen; };
				const swapKind = () => swapKindForSlide((host as LiveHost).__feybonShownSlide, shownSlide) === SWAP_IN_PLACE;
				// The same hash-is-a-filter argument the render caches make (see KeyInputs), applied to
				// the one other djb2 key in this file. Here a collision is not another deck's content —
				// it is the author's live CSS edit landing on the PATCH path, which reuses the resident
				// <style> and so silently never applies the new rules. Cheap to close: the two CSS
				// strings already exist, so the host holds them beside the sig and they decide the hit.
				const frameCss = { extraCss: authorCss, themeCss: extra?.css || '' };
				const sameFrameCss = (a: LiveHost['__feybonFrameCss']) => !!a && a.extraCss === frameCss.extraCss && a.themeCss === frameCss.themeCss;
				// RESTYLE sig — everything a theme/mode change CANNOT re-render in place: the frame
				// box (geom, which sizes the resident <style>'s singleSlideFrame + the iframe element)
				// and the mermaid <script> presence (prop-driven, so it can't be injected post-hoc).
				// Theme, mode, the composed CSS, and author extraCss all bake into the swappable
				// <style>, so they are DELIBERATELY absent here — a change in any of them keeps the
				// same geom+mermaid, hits the restyle path, and swaps the <style> instead of rewriting.
				const restyleSig = `${geom.width}x${geom.height}|${drawn ? 'M' : ''}|W:${webSig}`;
				// A DOCUMENT STILL LOADING IN THE FRAME: an adopted bake (adoptBake), or an earlier render's full write.
				// When it was built for this frame box, Mermaid presence and web policy (the restyle sig), the patch or
				// restyle path below can bring it up to date once it commits. So wait for that, bounded, instead of
				// writing a second document over one that is about to show the same slide. Past the bound the write
				// below replaces it, as any pending write is replaced. Without this wait a first Studio visit wrote the
				// preview twice under load: a second render with the same signature started 8 to 21 ms after the first
				// write, while it was still loading, found the patch guard closed, and wrote the whole document again
				// (14 of 23 loaded runs; engineering/decisions/2026-11-08-studio-newcomer-bake.md §7).
				// The wait releases no one and clears nothing. A document that loads resolves its own promise, for every
				// waiter at once. A render that gives up on it goes on to write, and that write releases every render
				// still waiting (the write site below). A render that stands down touches nothing: releasing the newer
				// write's waiters there is what would let a third render write over a document about to commit.
				// Re-wait, a bounded number of times, when a NEWER write replaced the document while this render waited
				// (a render that gave up on a document that never painted): that document is now
				// this render's best outcome, for the same reason the first one was.
				for (let round = 0; round < 3; round++) {
					const docLoad = (host as LiveHost).__feybonDocLoad;
					if (!docLoad || !(host as LiveHost).__feybonPendingLoad || (host as LiveHost).__feybonRestyleSig !== restyleSig) break;
					// A newer render already owns the frame: stand down now, rather than park and hold the scheduler.
					if (newerOwns()) return { ok: false, slides: 0, error: 'renderer disposed' };
					let waited: ReturnType<typeof setTimeout> | undefined;
					markGate(4);
					await Promise.race([docLoad, new Promise<void>((resolve) => { waited = setTimeout(resolve, DOC_LOAD_WAIT_MS); })]);
					clearTimeout(waited);
					// A newer render may have written while this one waited: it owns the frame now.
					if (disposed || !host.isConnected || newerOwns()) return { ok: false, slides: 0, error: 'renderer disposed' };
					// The same document: it loaded (patch it below) or the bound passed (write over it below).
					if ((host as LiveHost).__feybonDocLoad === docLoad) break;
				}
				const live = host.querySelector<HTMLIFrameElement>('iframe.live');
				// Skip the patch while a full-write srcdoc is still loading: its
				// contentDocument is briefly the OUTGOING one (which still has `.feybon`),
				// and patching THAT would be lost when the pending navigation commits. The
				// full write below sets __feybonPendingLoad and clears it in onload.
				if (
					live &&
					!(host as LiveHost).__feybonPendingLoad &&
					(host as LiveHost).__feybonFrameSig === sig &&
					sameFrameCss((host as LiveHost).__feybonFrameCss) &&
					live.contentDocument?.querySelector('.feybon')
				) {
					const tSan = performance.now();
					const safe = sanitizeOnce(out.html);
					const patchSanitizeMs = performance.now() - tSan;
					const tFrame = performance.now();
					const inPlace = swapKind();
					if (patchSlideBody(live, safe, inPlace)) {
						claim();
						prefetchImages(live);
						// Stamp only once the write LANDED. Stamping first meant a failed patch fell
						// through to the restyle path, which asks again — against an identity it had
						// just overwritten, so the second answer was always `in-place`.
						stampShownSlide();
						const tFit = performance.now();
						scaleFrame(host);
						const patchFitMs = performance.now() - tFit;
						// Defer the debug overlay one frame so it measures AFTER the resident
						// runtime re-stamps the swapped section's geometry (the full-write path
						// gets this for free by drawing in onload, post-layout).
						requestAnimationFrame(() => applyDebug(live, { force: null }));
						const now = performance.now();
						// Feed the SAME overlay signals the full-write path does (coalesce
						// count + engine per-stage stats + settled overflow), so the RENDER
						// breakdown / COALESCE / overflow chip stay accurate on patched renders
						// too — not just on full writes.
						const rec = recordRenderSample({ engineMs, sanitizeMs: patchSanitizeMs, frameMs: now - tFrame, fitMs: patchFitMs, totalMs: now - tStart, slides, srcBytes: shownBytes, coalesced, stats: out.stats, writePath: 'patch' });
						if (out.stats) {
							const countOverflow = () => {
								try {
									return live.contentDocument?.querySelectorAll('section.overflow').length ?? 0;
								} catch {
									return 0;
								}
							};
							const shown = patchOverflow(rec, countOverflow());
							setTimeout(() => patchOverflow(shown, countOverflow()), 600);
						}
						scheduleVizScan(() => live.contentDocument);
						return { ok: true, slides, error: null, writePath: 'patch' as const, page: splitPage, canSplit, webImagesBlocked };
					}
					// The live document vanished between the guard and the patch — fall
					// through to a full write below.
				}

				// RESTYLE FAST PATH. A theme / mode / palette change (the frame box + mermaid
				// unchanged) is the DOMINANT repeated action — and the full-write path below rewrites
				// the whole srcdoc for it, minting a fresh iframe realm every time; those detached
				// realms accumulate (~1.3 MB per toggle across the live previews — the theme-toggle
				// realm-churn leak, 2026-07-20-studio-audit-instrument-fix). Instead, when a live doc
				// already exists, swap the resident `<style id="feybon-theme">` in place and patch
				// the body — the same iframe + same realm, restyled. No reparse of the runtime, no new
				// realm. Falls through to a full write only when there is no live doc, a write is still
				// in flight, or the frame box / mermaid changed (which the resident <style>/<script>
				// can't express).
				const themeStyleEl = live?.contentDocument?.getElementById('feybon-theme') as HTMLStyleElement | null | undefined;
				if (
					live &&
					!(host as LiveHost).__feybonPendingLoad &&
					(host as LiveHost).__feybonRestyleSig === restyleSig &&
					themeStyleEl &&
					live.contentDocument?.querySelector('.feybon')
				) {
					const tSan = performance.now();
					const safe = sanitizeOnce(out.html);
					const restyleSanitizeMs = performance.now() - tSan;
					const tFrame = performance.now();
					// Swap the styles in place, then the body, in ONE task — the new palette applies
					// atomically with the new section, so a viewer never sees the old theme on the new
					// body (or vice-versa) for a frame.
					//
					// All THREE elements, because the sheet split them: the frame box (mode's
					// `color-scheme` lives here), the engine sheet, and the author's CSS. The sheet is
					// the one that cannot be a synchronous textContent write — it is a `<link>` now —
					// so `swapSharedSheet` overlaps the old and new sheets rather than blanking the
					// document between them, and this path WAITS for the new one to load before it
					// writes the other two and the body. Until then the old slide stays under the old
					// sheet, which is a frame the viewer has already seen.
					const doc = live.contentDocument as Document;
					const nextSheet = sharedSheetHref(out.css, preparedAbsoluteCss);
					// The sheet first, and the rest only once it has LOADED: the frame style, the author CSS
					// and the body then land in one task, so no frame paints the new slide under the old
					// sheet. (Doing the body first showed a pane slide's table at the wrong height until the
					// new sheet arrived.)
					// A newer render has already written its slide: do not swap the sheet under it.
					if (newerOwns()) return { ok: false, slides: 0, error: 'renderer disposed' };
					if (nextSheet) claim();
					const sheetLoaded = nextSheet ? swapSharedSheet(doc, nextSheet) : null;
					if (sheetLoaded) {
						// While the frame waits, its stored signature describes a sheet it no longer holds. Clear it, so a
						// render that starts now (the landing demo's palette picker does not queue its renders) misses the
						// patch path and goes through this one, where it waits on the same sheet instead of writing its
						// body into a document that is mid-swap and keeping a stale signature after.
						(host as LiveHost).__feybonFrameSig = undefined;
						markGate(5);
						await sheetLoaded;
						// The renderer may have been torn down, the frame's document replaced, or a newer render
						// written its slide, while the sheet loaded; either way this render has nothing left to patch
						// (DeckPreview reads this sentinel as no failure).
						if (disposed || !host.isConnected || live.contentDocument !== doc || newerOwns()) return { ok: false, slides: 0, error: 'renderer disposed' };
					}
					const frameEl = doc.getElementById('feybon-frame');
					if (frameEl) frameEl.textContent = styleElementText(frameStyleContent(mode, geom));
					if (!nextSheet) {
						// Fallback delivery — the sheet is an inline <style> in this document too.
						const inlineSheet = doc.getElementById('feybon-sheet');
						if (inlineSheet) inlineSheet.textContent = styleElementText(out.css);
					}
					// The mode rule the shared sheet leaves out (`splitModeRule`): a light/dark toggle lands here, not in a new sheet.
					const modeEl = doc.getElementById('feybon-sheet-mode');
					if (modeEl) modeEl.textContent = styleElementText(nextSheet ? splitModeRule(out.css).mode : '');
					themeStyleEl.textContent = styleElementText(authorStyleContent(authorCss));
					const inPlace = swapKind();
					if (patchSlideBody(live, safe, inPlace)) {
						claim();
						prefetchImages(live);
						// Stamp only once the write LANDED. Stamping first meant a failed patch fell
						// through to the restyle path, which asks again — against an identity it had
						// just overwritten, so the second answer was always `in-place`.
						stampShownSlide();
						(host as LiveHost).__feybonFrameSig = sig;
						(host as LiveHost).__feybonFrameCss = frameCss;
						(host as LiveHost).__feybonRestyleSig = restyleSig;
						const tFit = performance.now();
						scaleFrame(host);
						const restyleFitMs = performance.now() - tFit;
						requestAnimationFrame(() => applyDebug(live, { force: null }));
						const now = performance.now();
						const rec = recordRenderSample({ engineMs, sanitizeMs: restyleSanitizeMs, frameMs: now - tFrame, fitMs: restyleFitMs, totalMs: now - tStart, slides, srcBytes: shownBytes, coalesced, stats: out.stats, writePath: 'restyle' });
						if (out.stats) {
							const countOverflow = () => {
								try {
									return live.contentDocument?.querySelectorAll('section.overflow').length ?? 0;
								} catch {
									return 0;
								}
							};
							const shown = patchOverflow(rec, countOverflow());
							setTimeout(() => patchOverflow(shown, countOverflow()), 600);
						}
						scheduleVizScan(() => live.contentDocument);
						return { ok: true, slides, error: null, writePath: 'restyle' as const, page: splitPage, canSplit, webImagesBlocked };
					}
					// patchSlideBody failed (the live doc vanished mid-swap) — fall through to a full write.
				}

				let fr = host.querySelector<HTMLIFrameElement>('iframe.live');
				// The once-guarded onload-side work, shared by the reveal poll (armed at the srcdoc-write
				// site below, the iOS paint path) and the browser `onload` (assigned near that write).
				// Declared out here so both the (later) poll and the onload assignment can see it.
				let onFrameLoad: (() => void) | null = null;
				if (!fr) fr = mountLiveFrame(host, geom);
				// After the frame loads: fit it, then draw the layout debug overlay if the
				// deck opted in (`data-debug`, stamped from `debug:` front matter). This
				// single-slide path strictly FOLLOWS THE DECK (force:null) — it never reads
				// the toolbar override, so a specimen on the landing/showcase pages can't
				// inherit a debug flag a viewer flipped in the Studio/Playground.
				// Declared before onload so the (async) load handler closes over the
				// final values, stamped just below after the synchronous srcdoc setup.
				// srcBytes is captured as a number here so the closure doesn't retain
				// the whole `markdown` source string per live host.
				let tFrameStart = 0;
				let sanitizeMs = 0;
				const srcBytes = shownBytes;
				// Run exactly once — via the browser's `onload` (normal) OR the reveal poll's paint
				// detection (iOS, where onload is unreliable). The guard makes a double-trigger a no-op.
				let loadRan = false;
				// This write's number and document (`stampWrite`), set at the write below, and how often it re-sent it.
				let writeGen = 0;
				let written = '';
				let staleRewrites = 0;
				let answeredStale: Document | null = null;
				// Resolves this write's published load (assigned at the write below); a no-op until then.
				let settleWrite: () => void = () => {};
				onFrameLoad = () => {
					if (loadRan) return;
					// THE FRAME SHOWS THE DOCUMENT IT WAS LAST GIVEN (`stampWrite`). An older write's document that committed
					// after this write is stale: send this write's document again, and keep the load pending so nothing patches
					// or reveals the stale one as if it were this write's. A newer write's document belongs to that write.
					const shown = writtenBy(fr);
					if (shown < writeGen) {
						// One stale document arrives twice: the reveal poll sees it paint, then its own `load` fires while the
						// re-send is still in flight. Re-sending again there would restart that navigation and spend the budget on
						// one stale commit, so a document already answered is left alone. A disposed renderer sends nothing.
						const doc = fr.contentDocument;
						if (disposed || doc === answeredStale) return;
						answeredStale = doc;
						if (staleRewrites < STALE_REWRITES) {
							staleRewrites++;
							(host as LiveHost).__feybonStaleRewrites = ((host as LiveHost).__feybonStaleRewrites ?? 0) + 1;
							prevDoc = doc;
							prevHadFeybon = true;
							writeSrcdoc(fr, written, frameSlot(host));
						}
						return;
					}
					if (shown > writeGen) return;
					loadRan = true;
					// Fit first (timed around the existing clientWidth read — no extra
					// reflow), then debug overlay + video bridge which are outside the
					// measured fit. frameMs is the browser's own parse/layout of the
					// srcdoc: from the end of our synchronous setup below to this load event.
					// This srcdoc has committed — future same-sig renders may now patch it, and a render waiting on it
					// (the document-load wait above) may go ahead.
					(host as LiveHost).__feybonPendingLoad = false;
					settleWrite();
					const tFit = performance.now();
					// onload, when it DOES fire, is just one more reveal trigger — scaleFrame
					// fits and reveals via the content gate (frameHasPainted). The reveal poll
					// above is the reliable path on iOS where this event may never come.
					scaleFrame(host);
					const fitMs = performance.now() - tFit;
					applyDebug(fr, { force: null });
					// Parent-hosted video playback: tap a video poster in a Studio preview
					// to play the clip in a centered lightbox (the link guard bridges to it).
					installVideoBridge(fr.contentWindow);
					installCollageBridge(fr.contentWindow);
					// The frame is live: measure the deck's other photos through it, so the next slide
					// the reader turns to is stamped final before it paints.
					prefetchImages(fr);
					const now = performance.now();
					const rec = recordRenderSample({
						engineMs,
						sanitizeMs,
						frameMs: now - tFrameStart,
						fitMs,
						totalMs: now - tStart,
						slides,
						srcBytes,
						coalesced,
						stats: out.stats,
						writePath: 'write',
					});
					// Overflow settles AFTER load (font settle → the runtime's overflow
					// watcher toggles `section.overflow` inside the same-origin frame). Read
					// it once now and again after it settles, patching the sample in place
					// so the count is accurate without re-timing the render. Best-effort:
					// a cross-doc read can throw during teardown.
					if (out.stats) {
						const countOverflow = () => {
							try {
								return fr?.contentDocument?.querySelectorAll('section.overflow').length ?? 0;
							} catch {
								return 0;
							}
						};
						// Publish the immediate read AND a settled re-read through patchOverflow
						// — never an in-place mutation of the recorded sample. Mutating
						// `out.stats.overflow` here would poison patchOverflow's own
						// `overflow === n` change-guard, so a slide that already overflows at
						// load (immediate read == settled read) would never fire a re-render and
						// the chip would stay hidden. patchOverflow returns whichever sample is
						// now displayed, so the settled read patches the CURRENT one, not `rec`.
						const shownSample = patchOverflow(rec, countOverflow());
						setTimeout(() => patchOverflow(shownSample, countOverflow()), 600);
					}
					scheduleVizScan(() => fr?.contentDocument);
				};
				fr.onload = onFrameLoad;
				// The document the incoming srcdoc must REPLACE — the outgoing live document on a
				// subsequent write, or the freshly-created `about:blank` on the first write. The
				// reveal poll below fires the load-work only once the frame holds a NEW, PAINTED
				// document (identity !== this one): on a subsequent write the OLD `.feybon` lingers
				// until the new navigation commits, so a bare presence check would false-fire
				// onFrameLoad against the outgoing doc.
				let prevDoc = fr.contentDocument;
				// Did the OUTGOING doc already hold a slide? On the FIRST write it's `about:blank` (none),
				// so a painted `.feybon` is unambiguously the new one — presence alone fires, EXACTLY the
				// original create-path behavior (zero regression, and no dependence on whether the browser
				// mints a new document object for the first srcdoc navigation). On a SUBSEQUENT write it
				// does hold the old slide, so we additionally require a NEW document object (identity guard
				// below) — otherwise the lingering old `.feybon` would false-fire onFrameLoad before the
				// new navigation commits. Best-effort read (a same-origin doc won't throw, but guard for
				// teardown races).
				let prevHadFeybon = false;
				try {
					prevHadFeybon = !!prevDoc?.querySelector('.feybon');
				} catch {}
				// Mark the navigation in flight BEFORE assigning srcdoc: until onload (or the poll's
				// paint detection) clears it, the patch guard above must not touch the outgoing document.
				(host as LiveHost).__feybonPendingLoad = true;
				// STAMP HERE TOO. A full write changes the shown slide just as a patch does, and
				// leaving the identity behind describing a slide the frame is no longer showing
				// made the NEXT patch compare against it: navigate away on a full write, navigate
				// back, and the return trip was stamped `in-place` (found by the trio's checker).
				// The identity has to track the document, not the code path that wrote it.
				stampShownSlide();
				// This write replaces any document still loading (an adopted bake, an earlier write): release every
				// render waiting on it. Then publish THIS write's load, so a render that starts before it commits waits
				// for it and patches, instead of writing the same document again (the wait above).
				(host as LiveHost).__feybonDocSettle?.();
				(host as LiveHost).__feybonDocLoad = new Promise<void>((resolve) => {
					settleWrite = resolve;
				});
				(host as LiveHost).__feybonDocSettle = () => settleWrite();
				captureWrite?.({ html: out.html, css: out.css, mode, drawn, geom, extraCss: authorCss });
				// writeSrcdoc, not `fr.srcdoc =`: on Firefox a srcdoc set on a frame already in the page loses the service worker, so offline the
				// runtime, fonts and Mermaid fail to load after the first edit (lib/srcdoc-write.js).
				writeGen = (host as LiveHost).__feybonWriteGen = ((host as LiveHost).__feybonWriteGen ?? 0) + 1;
				written = stampWrite(docOrMount(fr, host, () => srcdoc(out.html, out.css, mode, drawn, geom, authorCss, preparedAbsoluteCss)), writeGen);
				writeSrcdoc(fr, written, frameSlot(host));
				// srcdoc() runs the sanitize pass; copy its duration out of the shared
				// closure var before an interleaved render can overwrite it.
				sanitizeMs = lastSanitizeMs;
				scaleFrame(host);
				// CONTENT-DRIVEN reveal poll — armed for EVERY full write (first mount AND every
				// subsequent edit), NOT just the create branch (#1163). iOS Safari fires the srcdoc
				// `onload` UNRELIABLY: on the FIRST load that left the frame scaled-but-stuck-hidden
				// forever (rev:NO — "the blank"); on a SUBSEQUENT write it left `__feybonPendingLoad`
				// stuck true, disabling the patch/restyle fast paths so every later edit fell back to a
				// full realm-churning rewrite — the very leak the restyle path exists to prevent. The
				// poll re-fits + reveals the moment the host has width AND the NEW doc has painted, and
				// fires the once-guarded onFrameLoad (which clears pendingLoad + re-enables the fast
				// paths) with NO dependence on the load event. There is deliberately NO force-reveal of
				// a still-not-good frame: the SKELETON model prefers the loader staying up over flashing
				// an unscaled/broken slide (DeckPreview keys its loader-fade on this reveal), and the
				// persistent host ResizeObserver keeps re-fitting after the poll ends. A fast re-edit can
				// start a new write before the previous paint — supersede that stale poll so only the
				// latest write's poll runs.
				const revealFr = fr;
				const stalePoll = (host as LiveHost).__feybonRevealPoll;
				if (stalePoll) {
					clearInterval(stalePoll);
					ownedIntervals.delete(stalePoll);
				}
				let revealTicks = 0;
				const revealPoll = setInterval(() => {
					revealTicks++;
					// Stop once the load-work cleared `__feybonPendingLoad` (its once-guarded run both
					// reveals the frame AND re-enables the fast paths), the host is gone, or the ~30s
					// budget is spent. Keying the stop on pendingLoad (NOT "looks revealed",
					// `opacity !== '0'`) is load-bearing: the persistent ResizeObserver can reveal the
					// frame via its OWN scaleFrame before this poll fires onFrameLoad, and stopping on
					// opacity there would strand `pendingLoad = true` → the fast paths stay disabled and
					// every edit falls to a full realm-churning re-write. A frame that truly never paints
					// simply stays on the safe write path (we never patch an unpainted doc).
					if (disposed || !host.isConnected || (host as LiveHost).__feybonPendingLoad === false || revealTicks > 300) {
						// Release the waiters on EVERY exit. A frame that never painted: they write as before. A host that left
						// the page (or a disposed renderer): they find it gone and stand down, instead of sitting out the whole
						// wait. That mattered once the wait grew to the poll's budget: a host detached and put back while its
						// document loads reloads the srcdoc, and on WebKit, whose srcdoc `onload` is unreliable, nothing else
						// would release them (the checker's review of the 30 s bound). Once the document has loaded, this is a
						// no-op: its promise is already settled.
						settleWrite();
						clearInterval(revealPoll);
						ownedIntervals.delete(revealPoll);
						if ((host as LiveHost).__feybonRevealPoll === revealPoll) (host as LiveHost).__feybonRevealPoll = undefined;
						return;
					}
					scaleFrame(host); // reveals IFF host width>0 AND the NEW srcdoc has painted .feybon — never a broken frame
					// Fire the once-guarded load-work on the FIRST paint of the NEW doc. When the outgoing
					// doc had no slide (first write) presence suffices; when it did (subsequent write) also
					// require a NEW document object, so the lingering old `.feybon` can't false-fire before
					// the new navigation commits.
					if (frameHasPainted(revealFr) && (!prevHadFeybon || revealFr.contentDocument !== prevDoc)) onFrameLoad?.();
				}, 100);
				ownedIntervals.add(revealPoll);
				(host as LiveHost).__feybonRevealPoll = revealPoll;
				host.classList.add('is-live');
				// Record the sig this full document was built for, so the NEXT render can
				// take the patch fast path above when nothing outside the section changed.
				(host as LiveHost).__feybonFrameSig = sig;
				claim();
				(host as LiveHost).__feybonFrameCss = frameCss;
				// Record the frame box + mermaid this srcdoc was built for, so the NEXT theme/mode/
				// palette change can take the RESTYLE fast path above (swap the <style> in place)
				// instead of rewriting the whole srcdoc and minting a new realm.
				(host as LiveHost).__feybonRestyleSig = restyleSig;
				// Stamp AFTER the synchronous setup (srcdoc build + sanitize + pre-load
				// fit) so frameMs isolates the browser's async parse/layout — the build
				// and sanitize costs are still captured by totalMs and sanitizeMs.
				tFrameStart = performance.now();
				return { ok: true, slides, error: null, writePath: 'write' as const, page: splitPage, canSplit, webImagesBlocked };
			})
			.then((r) => {
				markGate(r.ok ? 6 : r.error === 'renderer disposed' ? 7 : 8);
				return r;
			})
			.catch((e) => {
				markGate(8);
				// Surface failures in the console (the old landing bridge did; the
				// specimen also shows them via its status line) so a broken theme fetch
				// / engine error isn't swallowed silently on the landing islands.
				console.error('single-slide render failed', e);
				return { ok: false, slides: 0, error: String((e as Error)?.message || e) };
			});
	}

	/**
	 * Resolve when the engine bundle is present. On first call this also triggers
	 * the on-demand injection of the engine <script> (ensureEngine) if an
	 * engineUrl was supplied — so the bundle loads only when an island actually
	 * needs to render. Falls back to a bare poll if no URL was wired.
	 */
	function whenReady(): Promise<void> {
		if (ready()) return Promise.resolve();
		if (engineUrl) return ensureEngine(engineUrl);
		return new Promise((resolve) => {
			const t = setInterval(() => {
				if (ready()) {
					clearInterval(t);
					ownedIntervals.delete(t);
					resolve();
				}
			}, 50);
			// Tracked so dispose() cancels it — otherwise a host unmounted before the
			// engine loads (only the no-engineUrl fallback path: tests/legacy) would
			// leave this poll spinning forever.
			ownedIntervals.add(t);
		});
	}

	/**
	 * Call `cb` (debounced) whenever the palette or light/dark mode changes.
	 * Returns an unsubscribe that disconnects the observer. The observer sits on
	 * document.documentElement — a PERMANENT node — so it can NEVER be garbage-
	 * collected while the page lives, and its closure pins the whole renderer; a
	 * caller that can outlive the page (Astro soft-nav, or any re-init) MUST call
	 * the unsubscribe (specimen.js does, on teardown). dispose() also drops it.
	 */
	function onThemeChange(cb: () => void): () => void {
		let timer: ReturnType<typeof setTimeout>;
		const mo = new MutationObserver(() => {
			clearTimeout(timer);
			timer = setTimeout(cb, 80);
		});
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-palette', 'data-mode'] });
		themeObservers.add(mo);
		const unsub = () => {
			clearTimeout(timer); // clear the in-flight debounce so cb can't fire post-teardown
			mo.disconnect();
			themeObservers.delete(mo);
			themeUnsubscribes.delete(unsub);
		};
		themeUnsubscribes.add(unsub);
		return unsub;
	}

	/**
	 * Release everything this renderer owns — the per-host ResizeObservers, their
	 * module-level `scaleTargets` entries (the GC root that would otherwise keep a
	 * detached preview `<figure>`→`<iframe>` subtree alive), the theme-change
	 * observer(s) on the immortal documentElement, and the pending reveal timers.
	 * Idempotent. React hosts call this on unmount (DeckPreview); imperative
	 * callers (specimen) call it on page teardown. It does NOT remove the iframe
	 * from the DOM — the caller owns the host node's lifecycle (React unmounts it).
	 */
	function dispose(): void {
		const wasDisposed = disposed;
		disposed = true; // stop any in-flight renderInto from re-registering below
		// Release the whole-deck memo — but ONLY when this is the LAST live renderer on the page.
		//
		// It is bounded at one entry, so holding it is not a leak; the reason to drop it is that
		// this function's doctrine is to release every module-level root the file owns, and leaving
		// the last-viewed deck's HTML (up to ~285KB on a 117-slide deck) resident after the final
		// preview unmounts is the kind of quiet retention it exists to prevent.
		//
		// THE REFCOUNT IS #1463's DOING. `dispose()` used to be a teardown event — a grid closing, a
		// pane swapping — so clearing a shared cache from it cost one re-render, once. Two-way
		// windowing (slide-thumb.tsx) makes a thumbnail unmount every time the budget reclaims its
		// slot, i.e. at SCROLL FREQUENCY, and each of those wiped the memo for every OTHER host on
		// the page. Worst exactly where the memo matters most: Present's overview on a deck with a
		// deck-derived fact renders the WHOLE DECK per tile and shares one entry across the grid, so
		// every eviction cost the next tile a cold whole-deck parse (~39ms on a 58-slide deck) where
		// the grid had paid one in total. It reached the Studio's own preview behind an open picker.
		//
		// This is the SAME argument `clearDeckMemo`'s own doc comment already makes for why
		// `dispose()` must not touch `sliceCache` ("dispose() is PER-RENDERER while the slice cache
		// is module-level and shared"). Once recycling exists, the memo is in that category too.
		//
		// `counted` guards a renderer constructed but never rendered — it never joined the count, so
		// it must not leave it. `wasDisposed` keeps the decrement exactly-once, since dispose() is
		// documented idempotent.
		if (!wasDisposed && counted) {
			liveRenderers -= 1;
			if (liveRenderers <= 0) {
				liveRenderers = 0;
				clearDeckMemo();
			}
		}
		for (const ro of ownedObservers) {
			try {
				ro.disconnect();
			} catch {}
		}
		ownedObservers.clear();
		for (const h of ownedHosts) {
			scaleTargets.delete(h);
			// Drop the font-gate wake reference too. It holds a Promise from the IFRAME'S
			// OWN REALM, so leaving it on a host pins that whole detached realm for the
			// host's lifetime — the class `2026-07-17-preview-accumulation-leaks.md` exists
			// for, and reachable in practice because a subsequent full write never resets
			// `opacity` to '0', so `facesReady` is not called again to overwrite it. One
			// realm per host rather than N, but this file's doctrine is to release every
			// root it owns, and this is one.
			(h as LiveHost).__feybonFontWake = undefined;
			// An adopted bake this renderer wrote: release its waiters, so a later renderer on the same host (a StrictMode
			// remount) does not wait on a load this renderer's cleared poll will never report.
			(h as LiveHost).__feybonDocSettle?.();
			(h as LiveHost).__feybonDocLoad = undefined;
			(h as LiveHost).__feybonDocSettle = undefined;
		}
		ownedHosts.clear();
		// Unsubscribe theme watchers via their own closures so the pending debounce
		// timer is cleared too (a bare mo.disconnect() would leave it armed).
		for (const unsub of [...themeUnsubscribes]) unsub();
		themeUnsubscribes.clear();
		for (const mo of themeObservers) {
			try {
				mo.disconnect();
			} catch {}
		}
		themeObservers.clear();
		for (const t of ownedTimers) clearTimeout(t);
		ownedTimers.clear();
		// This clears the reveal poll too (it's in ownedIntervals). We deliberately do NOT null the
		// host's `__feybonRevealPoll` field here — the interval is already stopped, and the module's
		// re-register path is safe: the next write's supersession clears that stale id (a harmless
		// no-op on an already-cleared interval) before arming a fresh poll.
		for (const iv of ownedIntervals) clearInterval(iv);
		ownedIntervals.clear();
	}

	return { renderInto, adoptBake, whenReady, onThemeChange, scaleFrame, ready, prefetchTheme, dispose };
}

export type SingleSlideRenderer = ReturnType<typeof createSingleSlideRenderer>;
