// deck-render.js — the Playground's live filmstrip: render a deck into ONE persistent iframe
// and keep it current, cheaply.
//
// Split out of deck-preview.js (2026-09-28) because only the Playground runs it. deck-preview.js
// is also the Studio's frame BUILDER (buildSrcdoc, the agents, the print sheet), and everything
// in one module ships in one chunk: the Playground-only controller below sat in the Studio's
// eager bundle, and the virtual list would have added more. The builder stays shared; the
// controller lives here and loads only with the Playground.
//
// Four write paths, cheapest first:
//   · PATCH   — replace only the sections whose HTML changed (patchSections);
//   · RESTYLE — a theme or mode flip swaps the stylesheet and the sections in place
//               (restyleDocument);
//   · WINDOW  — the VIRTUAL filmstrip mounts the slides in view and returns the rest to
//               placeholders as the reader scrolls (attachVirtual / syncVirtual / mountAround);
//   · WRITE   — a new srcdoc, only when the document's shape or assets change (renderDeck).
import remoteRef from '../../../lib/core/remote-ref.js';
import { webPolicySig } from '../../../lib/core/subresource-csp.mjs';
import { SWAP_REFLOW, sectionSwapKind } from '../../../lib/core/swap-kind.mjs';
import { markupHasDrawnFence } from '../../../lib/plugins/drawn-probe.mjs';
import { pluginAssetsUsed } from '../../../lib/plugins/plugin-assets.mjs';
import { partsForHtml } from '../../../lib/runtime/parts/table.mjs';
import { sanitizeSlideHtml } from '../lib/sanitize-slide-html.js';
import { writeSrcdoc } from '../lib/srcdoc-write.js';
import { windowFor } from '../lib/veduta/core.js';
import { buildSrcdoc, docStyleText, SCAN_SHELL } from './deck-preview.js';
import { paneLayoutsSig } from './pane-sheet-sig.js';
import { splitSections } from './preview-virtual.js';
import { LV_ATTR, placeholderOf, SLIDE_SELECTOR, virtualHtml, visibleRange, windowRange, withIndex } from './virtual-window.js';

export { paneLayoutsSig };

// Patch only the <section> nodes whose HTML changed. Returns true on success
// (a live .feybon was found), false to signal the caller to fall back to a full
// write. `prev`/`next` are arrays of per-slide HTML strings (splitSections).
export function patchSections(frame, next, prev) {
	const doc = frame.contentDocument;
	const feybon = doc?.querySelector('.feybon');
	if (!feybon) return false;
	const cur = feybon.querySelectorAll(SLIDE_SELECTOR);
	// SAY WHICH KIND OF SWAP THIS IS, BEFORE THE WRITE — the same contract
	// `patchSlideBody` carries in single-slide-render.ts, and for the same reason: the
	// runtime holds a rendered diagram while an edited fence re-renders, and only the
	// caller knows whether a replaced section is the SAME slide edited or a different one
	// arriving. Stamped before the write, because the runtime reads it from the observer
	// callback that write triggers. See adoptOutgoingDiagrams in lib/runtime/index.js.
	//
	// This used to answer "did the slide COUNT change?", which is not the question. Equal
	// counts are what a reorder and a same-length deck paste both have, and both were
	// stamped `in-place` — one slide's diagram into another slide's box, the exact defect
	// the stamp exists to stop. `sectionSwapKind` asks what an edit actually is: exactly
	// one section's HTML changed. See lib/core/swap-kind.mjs.
	const kind = next.length !== cur.length ? SWAP_REFLOW : sectionSwapKind(prev || [], next);
	// A VIRTUAL filmstrip (virtual-window.js) keeps most slides as placeholders. A changed
	// slide stays what it was — a placeholder is replaced by the new slide's placeholder, a
	// mounted slide by the new slide — so an edit never mounts slides nobody is looking at.
	const range = mountedRange(cur, feybon);
	if (next.length !== cur.length) {
		feybon.setAttribute('data-feybon-swap', kind);
		// Slide added/removed: rebuild the filmstrip body only — no script re-eval;
		// the runtime/Mermaid/FIT/SYNC agents persist and re-process.
		feybon.innerHTML = range ? next.map((sec, i) => (i >= range.lo && i <= range.hi ? withIndex(sec, i) : placeholderCached(sec))).join('\n') : next.join('\n');
	} else {
		const p = prev || [];
		// STAMP ONLY WHEN A WRITE WILL FOLLOW. The runtime reads this once and clears it, so
		// a stamp with no mutation behind it is never consumed — it just stands there for
		// whatever burst comes next to read. Set it on the first section that will actually
		// be replaced rather than before the loop, where a section whose HTML parses to no
		// element child would leave `in-place` latched having written nothing.
		let stamped = false;
		for (let i = 0; i < next.length; i++) {
			if (p[i] === next[i]) continue;
			const holder = doc.createElement('div');
			holder.innerHTML = !range ? next[i] : cur[i]?.hasAttribute(LV_ATTR) ? placeholderCached(next[i]) : withIndex(next[i], i);
			const fresh = holder.firstElementChild;
			if (fresh && cur[i] && !stamped) {
				feybon.setAttribute('data-feybon-swap', kind);
				stamped = true;
			}
			// CARRY THE FOCUS MARK ACROSS THE SWAP. `db-active` is the host's own marker on the slide in focus
			// (reading-page.ts); the runtime's diagram scope key reads the section's class list, so a replacement
			// WITHOUT the mark keys differently from the section it replaces and the runtime refuses to hold the
			// old diagram while the new one draws: the slot sat empty for about 11 frames per keystroke in the
			// Playground, where the Studio holds. The mark is re-applied by the next focus report either way.
			if (fresh && cur[i]?.classList.contains('db-active')) fresh.classList.add('db-active');
			if (fresh && cur[i]) feybon.replaceChild(fresh, cur[i]);
		}
	}
	const w = frame.contentWindow;
	if (w?.__feybonTag) w.__feybonTag();
	if (w?.__feybonFit) w.__feybonFit();
	return true;
}

// Restyle a live document in place: the `#feybon-doc` stylesheet AND every section, in one
// synchronous task (so no frame paints the new theme over the old sections, or the reverse).
// The sections are all replaced, not diffed — a theme can change engine output anywhere,
// and a full replacement is what tells the runtime every slide is new (`SWAP_REFLOW`).
// Returns false when there is no live document to restyle; the caller then writes one.
export function restyleDocument(frame, sections, styleText) {
	const doc = frame.contentDocument;
	const feybon = doc?.querySelector('.feybon');
	const styleEl = doc?.getElementById('feybon-doc');
	if (!feybon || !styleEl) return false;
	// textContent, never markup: a `</style>` in the text cannot end the element here, and
	// `docStyleText` already ran the engine sheet through `sanitizeStyleText`, per HARD RULE #22.
	styleEl.textContent = styleText;
	feybon.setAttribute('data-feybon-swap', SWAP_REFLOW);
	const range = mountedRange(feybon.querySelectorAll(SLIDE_SELECTOR), feybon);
	feybon.innerHTML = range ? sections.map((sec, i) => (i >= range.lo && i <= range.hi ? withIndex(sec, i) : placeholderCached(sec))).join('\n') : sections.join('\n');
	const w = frame.contentWindow;
	if (w?.__feybonTag) w.__feybonTag();
	if (w?.__feybonFit) w.__feybonFit();
	return true;
}

// ── The virtual filmstrip controller ─────────────────────────────────────────────
// The frame holds every slide as a <section>, but only the ones in view (plus an overscan)
// are REAL; the rest are placeholders — the slide's own open tag, empty (virtual-window.js).
// These functions move that window as the reader scrolls. They run in the PARENT, on the
// sanitized per-slide strings `renderDeck` keeps in its state, so every byte that reaches the
// frame has been through the sanitizer (HARD RULE #22) exactly as the patch path's have.

// Placeholders are rebuilt on every count change and every scroll that unmounts a slide, from
// strings that rarely change between renders — so keep them. Bounded, and dropped whole: a
// cache miss costs one walk of one slide's HTML.
const placeholderCache = new Map();
// Bounded by the KEYS' size, not their count: a key is a whole section's HTML, and a deck of
// data-URI images flipped through a few palettes (every flip changes every section string) held
// hundreds of MB under a 4000-entry cap (found by the red team). 8M characters is ~16MB.
let placeholderCacheChars = 0;
const PLACEHOLDER_CACHE_CHARS = 8_000_000;
function placeholderCached(sec) {
	let ph = placeholderCache.get(sec);
	if (ph === undefined) {
		if (placeholderCacheChars + sec.length > PLACEHOLDER_CACHE_CHARS) {
			placeholderCache.clear();
			placeholderCacheChars = 0;
		}
		ph = placeholderOf(sec);
		placeholderCache.set(sec, ph);
		placeholderCacheChars += sec.length;
	}
	return ph;
}

/** The inclusive range of REAL sections, or null for a document that is not virtual (no
 *  `data-lv` on the filmstrip and no placeholder in it). A virtual deck short enough to be
 *  fully mounted still answers with a range, so a slide typed onto its end is windowed too. */
function mountedRange(cur, feybon) {
	let lo = -1;
	let hi = -1;
	let virtual = !!feybon?.hasAttribute?.('data-lv');
	for (let i = 0; i < cur.length; i++) {
		if (cur[i].hasAttribute(LV_ATTR)) virtual = true;
		else {
			if (lo < 0) lo = i;
			hi = i;
		}
	}
	if (!virtual) return null;
	return lo < 0 ? { lo: 0, hi: -1 } : { lo, hi };
}

// How many slides to keep mounted on each side of the view. A move is TRIGGERED when the slide
// one past the view is not mounted (NEED), and then mounts three ahead (MOUNT), so a steady
// scroll pays a mount every few slides rather than on every one: each mount costs a runtime
// pass over the document, whatever it adds. UNMOUNT only five behind (KEEP), so scrolling back
// and forth over a boundary does not churn the same slides in and out.
const NEED_OVERSCAN = 1;
const MOUNT_OVERSCAN = 3;
const KEEP_OVERSCAN = 5;
const STAGE_BAND = { need: NEED_OVERSCAN, mount: MOUNT_OVERSCAN, keep: KEEP_OVERSCAN };

/**
 * What the window does for a reader at `vp` (the frame's viewport over the slide list), from
 * Veduta's `multi` policy. `mount` is the visible slides plus MOUNT either side and `keep` is
 * the visible slides plus KEEP: the same two runs this file always computed. `settled` is
 * whether the run mounted right now (`held`) is still the answer, by the band rule (NEED /
 * KEEP + MOUNT), so a move is skipped; it is only worked out when `held` is given. Pure
 * arithmetic with no DOM, so it is safe on the scroll path.
 */
export function mountPlan(count, vp, first, held) {
	const at = (over, previous) =>
		windowFor({
			policy: 'multi',
			stage: 'scrolled',
			count,
			focus: first,
			viewports: { stage: vp },
			overscan: { stage: over },
			hysteresis: !!previous,
			previous,
		}).state.runs.stage;
	const mount = at({ need: NEED_OVERSCAN, mount: MOUNT_OVERSCAN, keep: KEEP_OVERSCAN }, null);
	const keep = at({ need: NEED_OVERSCAN, mount: KEEP_OVERSCAN, keep: KEEP_OVERSCAN }, null);
	if (!held) return { mount, keep, settled: null };
	const run = at(STAGE_BAND, { runs: { stage: held }, caps: {} });
	return { mount, keep, settled: run.lo === held.lo && run.hi === held.hi };
}

// Scroll seek: a scroll crossing the viewport in under this many ms is a fling, not reading.
const SEEK_VIEWPORT_MS = 150;
// …and a fling that stops (no frame for this long) mounts where it landed.
const SEEK_REST_MS = 90;
// How long a `mountAround` landing stays pinned: the longest smooth step (scrollWalk's 1200ms
// guard window) and a margin.
const PIN_MS = 1500;

/**
 * Mount `[lo, hi]` and unmount everything outside `[keepLo, keepHi]`, in ONE task, so a paint
 * never shows half a window. Stamped `reflow` before the writes — never `in-place`: a mount is
 * a different slide arriving, and `in-place` would let the runtime hand one slide's diagram to
 * another (lib/core/swap-kind.mjs). Returns whether anything changed.
 */
function applyWindow(frame, sections, lo, hi, keepLo, keepHi, joined = false, pin = null) {
	const doc = frame.contentDocument;
	const feybon = doc?.querySelector('.feybon');
	if (!feybon || !sections) return false;
	const cur = feybon.querySelectorAll(SLIDE_SELECTOR);
	if (cur.length !== sections.length || !mountedRange(cur, feybon)) return false;
	let changed = false;
	let unfitted = false;
	// Where the frame is scrolled BEFORE the swaps. A placeholder is sized exactly like its slide, so a swap
	// should never move the scroll, and the check after the loop puts it back if one did.
	const win = frame.contentWindow;
	const y0 = win ? win.scrollY : 0;
	const swap = (i, html) => {
		const holder = doc.createElement('div');
		holder.innerHTML = html;
		const fresh = holder.firstElementChild;
		if (!fresh) return;
		// Stamped only once a node really is about to be swapped: a stamp with no write behind it
		// would latch onto the runtime's next unrelated pass.
		if (!changed) {
			feybon.setAttribute('data-feybon-swap', SWAP_REFLOW);
			changed = true;
		}
		// Hand the fit the element it replaces already had (a placeholder is fitted exactly like
		// its slide), so a mount costs no whole-filmstrip fit pass: that loop visits every slide.
		const old = cur[i];
		if (old.__lfT) {
			fresh.style.transformOrigin = 'top left';
			fresh.style.transform = old.style.transform;
			fresh.style.marginBottom = old.style.marginBottom;
			fresh.__lfT = old.__lfT;
			fresh.__lfM = old.__lfM;
		} else unfitted = true;
		feybon.replaceChild(fresh, old);
	};
	let from = keepLo;
	let to = keepHi;
	if (joined) {
		// Grow outward from the mounted run through slides that are already real, stopping at the first placeholder.
		from = lo;
		to = hi;
		while (from - 1 >= keepLo && from - 1 >= 0 && !cur[from - 1].hasAttribute(LV_ATTR)) from--;
		while (to + 1 <= keepHi && to + 1 < cur.length && !cur[to + 1].hasAttribute(LV_ATTR)) to++;
	}
	for (let i = 0; i < cur.length; i++) {
		const ph = cur[i].hasAttribute(LV_ATTR);
		if (ph && i >= lo && i <= hi) swap(i, withIndex(sections[i], i));
		else if (!ph && (i < from || i > to) && !(pin && i >= pin.lo && i <= pin.hi)) swap(i, placeholderCached(sections[i]));
	}
	// A SWAP MUST NOT MOVE THE READER. Under load Chromium can drop a wheel scroll at the first layout after
	// the swap. The frame lands back on the offset the last programmatic `scrollTo` wrote: that is what the
	// numbers show, and the mechanism is inferred, not traced inside Chromium. Hooks on every scroll writer in
	// the frame logged no script asking for the move, and `overflow-anchor: none` does not stop it. Measured on the built Playground at
	// `?c=kpi` with the map open, under `--workers=4` load: a wheel took the frame from 15 to 2094, Veduta
	// mounted slides 6 to 8 on the next frame, and the first `replaceChild` put the frame back at 15. The bar
	// then read "1 / 14" with the reader's slide gone, in 21 runs of 40 (`playground-map.spec.ts`, "scrolling
	// the preview moves the rail"). Putting `y0` back here held 48 of 48 in a diagnostic run. Reading `scrollY`
	// lays the frame out once per window move, and the next paint would have done that layout anyway.
	// Not when a swap went in UNFITTED: that slide is full size until the fit below runs, so it really is taller
	// than its placeholder, and the browser's scroll anchoring is right to move the frame for it. That skips the
	// whole move, fitted swaps included, which is a known gap: a move goes in unfitted only before the frame's
	// first fit, because every element carries its fit after that.
	// ONLY A JUMP OF HALF A PANE OR MORE. A finger scroll still in progress also moves `scrollY` across the swap:
	// iOS Safari scrolls on its own thread, and the layout this read forces can hand the page the newer offset. A
	// 1 px threshold took that for a drop and wrote the old offset back, which also kills the flick's momentum.
	// On the owner's iPhone, the preview then did not move at all, with the map open (#3428). The drop it guards
	// against moved the frame three panes. No reader's own scroll moves it half a pane inside one task.
	if (changed && !unfitted && win && Math.abs(win.scrollY - y0) >= win.innerHeight / 2) win.scrollTo({ top: y0, behavior: 'instant' });
	// Whatever was cached about this window is stale now — the next scroll re-reads it.
	if (changed && frame.contentWindow) frame.contentWindow.__lvGeom = null;
	if (unfitted) frame.contentWindow?.__feybonFit?.();
	return changed;
}

/**
 * Bring the window to wherever the frame is scrolled. Geometry is read from the sections
 * themselves (placeholders are sized exactly like slides), so it needs no knowledge of the
 * scale, the gap or the frame's padding.
 *
 * Most scroll frames move nothing: the view is still inside the mounted run. So the first
 * pass caches the geometry (slide 0's document top, the pitch) and the mounted run on the
 * frame's window, and every later frame answers from arithmetic alone — no query, no rect,
 * so no forced layout. The cache is keyed on the section list and the viewport size (a
 * resize re-fits, a render replaces the list), and every window move drops it.
 */
export function syncVirtual(frame, state) {
	const sections = state?.lastSections;
	const win = frame?.contentWindow;
	if (!win || !sections?.length) return false;
	const g = win.__lvGeom;
	// …and on the fit's scale, read off slide 0's own transform (a style read, no layout): a refit
	// can rescale with no resize event — the splitter drag suspends the fit and resumes it on
	// release — and a cache that missed it answered scrolls from the old pitch, leaving a blank
	// placeholder in view (found by the red team).
	if (g && g.sections === sections && g.w === win.innerWidth && g.h === win.innerHeight && g.first?.isConnected && g.first.style.transform === g.scale) {
		const vis = visibleRange(win.scrollY, win.innerHeight, g.top, g.pitch, sections.length);
		if (!vis) return false;
		// Unmount lazily: a run up to MOUNT past KEEP is left alone, so trimming one slide off
		// the back never costs a move of its own — the next mount trims it. Veduta's band rule
		// answers "no move" by handing the held run back unchanged.
		const plan = mountPlan(sections.length, { y: win.scrollY, h: win.innerHeight, top: g.top, pitch: g.pitch }, vis.first, { lo: g.lo, hi: g.hi });
		if (g.contiguous && plan.settled) return false;
	}
	const feybon = frame.contentDocument?.querySelector('.feybon');
	if (!feybon) return false;
	const cur = feybon.querySelectorAll(SLIDE_SELECTOR);
	if (cur.length !== sections.length) return false;
	const now = mountedRange(cur, feybon);
	if (!now) return false;
	const r0 = cur[0].getBoundingClientRect();
	const pitch = cur.length > 1 ? cur[1].getBoundingClientRect().top - r0.top : r0.height;
	const top = win.scrollY + r0.top;
	const vis = visibleRange(win.scrollY, win.innerHeight, top, pitch, cur.length);
	if (!vis) return false;
	const { mount, keep: kept } = mountPlan(cur.length, { y: win.scrollY, h: win.innerHeight, top, pitch }, vis.first, null);
	// A pinned landing (mountAround) stays mounted until its scroll has had time to arrive.
	const pin = win.__lvPin;
	const changed = applyWindow(frame, sections, mount.lo, mount.hi, kept.lo, kept.hi, true, pin && pin.until > Date.now() ? pin : null);
	// Re-read the run after a move (the old NodeList holds the replaced nodes). This runs only
	// when something mounted, never on the settled frames the cache answers.
	const after = changed ? feybon.querySelectorAll(SLIDE_SELECTOR) : cur;
	const run = changed ? mountedRange(after, feybon) : now;
	const contiguous = !!run && run.hi >= run.lo && isContiguous(after, run);
	const runLo = run?.lo ?? 0;
	const runHi = run?.hi ?? -1;
	const first = after[0];
	win.__lvGeom = { sections, w: win.innerWidth, h: win.innerHeight, top, pitch, lo: runLo, hi: runHi, contiguous, first, scale: first?.style.transform };
	return changed;
}

/** Whether every section in the mounted run `[lo, hi]` is real (no placeholder hole). */
function isContiguous(cur, run) {
	for (let i = run.lo; i <= run.hi; i++) if (cur[i].hasAttribute(LV_ATTR)) return false;
	return true;
}

/** Mount the slides around `index` before something scrolls to it (a step, a caret jump), so
 *  the reader lands on a real slide rather than on a placeholder that fills in a frame later. */
export function mountAround(frame, state, index) {
	const n = state?.lastSections?.length || 0;
	const mount = windowRange(index, index, n, MOUNT_OVERSCAN);
	if (!mount) return false;
	// Keep what is mounted now as well: the scroll that follows passes through it.
	const fey = frame?.contentDocument?.querySelector('.feybon');
	const cur = fey?.querySelectorAll(SLIDE_SELECTOR);
	const now = cur ? mountedRange(cur, fey) : null;
	const keepLo = now && now.hi >= now.lo ? Math.min(now.lo, mount.lo) : mount.lo;
	const keepHi = now && now.hi >= now.lo ? Math.max(now.hi, mount.hi) : mount.hi;
	// PIN the target while the scroll to it travels. A smooth scroll's first frames are still
	// near where it started, and a window move there would unmount the slides just mounted for
	// the landing — the reader would arrive on placeholders.
	const win = frame?.contentWindow;
	if (win) win.__lvPin = { lo: mount.lo, hi: mount.hi, until: Date.now() + PIN_MS };
	return applyWindow(frame, state.lastSections, mount.lo, mount.hi, keepLo, keepHi);
}

/**
 * Follow the frame's scroll and size. Once per document (a new srcdoc is a new window), and
 * throttled to one window move per frame. `getState` is read on every event, not captured:
 * the host replaces its state object on a fresh render. `onChange` hears, 120ms after the
 * scroll comes to rest, that something mounted or unmounted — the host's overlays rebind there.
 */
export function attachVirtual(frame, getState, onChange) {
	const win = frame?.contentWindow;
	if (!win || win.__lvAttached) return;
	win.__lvAttached = true;
	let raf = 0;
	let settle = 0;
	let seekRest = 0;
	let lastY = win.scrollY;
	let lastT = win.performance.now();
	// The host's rebind (overlays, chart detail, scenes) re-queries the whole filmstrip, so it
	// runs once the scroll comes to rest, not on every slide that passes mid-flight.
	const settled = () => {
		settle = 0;
		onChange?.();
	};
	const sync = () => {
		if (!syncVirtual(frame, getState())) return;
		if (settle) win.clearTimeout(settle);
		settle = win.setTimeout(settled, 120);
	};
	// SCROLL SEEK (react-virtuoso's name for it): a fling that crosses the viewport faster than
	// SEEK_VIEWPORT_MS passes slides no one can read, and mounting each one costs a runtime pass.
	// While it lasts, the placeholders ride through and nothing mounts; once the speed drops
	// under the line — or the scroll stops for SEEK_REST_MS — the window catches up in one move.
	const tick = () => {
		raf = 0;
		const now = win.performance.now();
		const dt = Math.max(1, now - lastT);
		const speed = Math.abs(win.scrollY - lastY) / dt;
		lastY = win.scrollY;
		lastT = now;
		if (speed > win.innerHeight / SEEK_VIEWPORT_MS) {
			if (seekRest) win.clearTimeout(seekRest);
			seekRest = win.setTimeout(() => {
				seekRest = 0;
				lastT = win.performance.now();
				sync();
			}, SEEK_REST_MS);
			return;
		}
		sync();
	};
	const schedule = () => {
		if (!raf) raf = win.requestAnimationFrame(tick);
	};
	win.addEventListener('scroll', schedule, { passive: true });
	win.addEventListener('resize', schedule);
	schedule();
}

// The reader's place in a live filmstrip: the first section whose foot is still on screen,
// and the fraction of it scrolled past. Null at the top (nothing to restore) or with no
// live document.
function readAnchor(frame) {
	try {
		const win = frame.contentWindow;
		const secs = frame.contentDocument?.querySelector('.feybon')?.querySelectorAll(SLIDE_SELECTOR);
		if (!win || !secs?.length || !(win.scrollY > 0)) return null;
		for (let i = 0; i < secs.length; i++) {
			const r = secs[i].getBoundingClientRect();
			// The AUTHORED slide too (`data-feybon-slide`, `3` or `3.2` on a split page): a size
			// change can split a slide into pages, and then index N names a different slide.
			if (r.bottom > 0) return { index: i, frac: r.height ? Math.max(0, -r.top) / r.height : 0, slide: (secs[i].getAttribute('data-feybon-slide') || '').split('.')[0] };
		}
	} catch {
		/* a frame mid-navigation */
	}
	return null;
}

// Render a deck into a persistent iframe: patch when the live document already
// matches this render's signature, else a full srcdoc write. `state` is opaque
// host-held bookkeeping ({ frameSig, lastSections }) — pass it back each call.
// `sig` must capture everything baked into the document outside the <section>s
// (theme/mode/size, and for the studios the live token/component CSS). `fresh`
// forces a full write (deck swap → reset runtime/Mermaid state).
/** The scrollbar color the PAGE resolves on its root (native-widgets.css: the palette's muted mark), as the
 *  "thumb track" pair CSS takes back. The frame cannot read the page's tokens, so it is handed the result and
 *  matches the editor's scrollbar in every palette and mode. True when the page has none to give. */
function hostScrollbarColor() {
	try {
		const c = getComputedStyle(document.documentElement).scrollbarColor;
		return c && c !== 'auto' ? c : true;
	} catch {
		return true;
	}
}

/** The page's accent as a color the frame can use (it cannot read the page's tokens): the root's caret color is
 *  `var(--accent)` already resolved (native-widgets.css). Null when there is none, and then nothing is outlined. */
function hostAccent() {
	try {
		const c = getComputedStyle(document.documentElement).caretColor;
		return c && c !== 'auto' ? c : null;
	} catch {
		return null;
	}
}

export function renderDeck({ frame, html, css, mode, geom, sig, state, fresh = false, restyleKey = /** @type {string|null} */ (null), virtual = false, scrollbar = true, activeBar = true, ...rest }) {
	// The live preview is scrolled by a person, so its frame gets the thin scrollbar (docStyleText).
	const opts = { scrollbar: scrollbar === true ? hostScrollbarColor() : scrollbar, activeBar: activeBar === true ? hostAccent() : activeBar, ...rest };
	const st = state || { frameSig: '', lastSections: null };
	// A VIRTUAL filmstrip's placeholder: the slide's own box, empty, until the slide mounts. A
	// faint wash of the frame's text color reads as "a slide is here" in light and dark alike,
	// without guessing the slide's own palette. Added here, not in the shared builder, so the
	// Studio (which never writes a placeholder) does not carry it — and on both the write and
	// the restyle path, which build the sheet from this same `css`.
	if (virtual) css = `${css || ''}.feybon>div[data-lv-ph]{display:block;width:${geom?.w || 1280}px;height:${geom?.h || 720}px;transform-origin:top left;background:color-mix(in srgb,currentColor 6%,transparent);}`;
	// INCREMENTAL SANITIZE (the typing hot path). #616 T-CONTENT still requires every
	// section reach the frame sanitized — but DOMPurify over the WHOLE deck is ~half
	// the per-keystroke render cost on a big deck and grows with slide count (a
	// 50-slide edit spends ~28ms here), enough to push the render past the frame
	// scheduler's 50ms heavy backstop into the 120ms-coalesce regime. So split the
	// RAW engine HTML per-section and sanitize only the sections whose raw HTML
	// changed, reusing the prior render's sanitized output for the rest (cache in
	// `state`). Per-section sanitize is byte-identical to whole-deck sanitize —
	// sections are independent and the allowlisted <section> boundaries are preserved
	// — locked by deck-preview.sanitize-cache.test.ts.
	// Web images the reader has not allowed become placeholders on BOTH paths (buildSrcdoc does
	// it for the write path; the patch path below would otherwise swap in the raw address).
	// The site's own origin is not a web image: it serves the `sample:` art (remote-ref.js withOwnOrigin).
	const web = remoteRef.blockWebImages(html, remoteRef.withOwnOrigin(opts.webOrigins || []));
	html = web.html;
	const rawSections = splitSections(html);
	const prevCache = st.sanitizeCache instanceof Map ? st.sanitizeCache : null;
	const nextCache = new Map();
	const sections = rawSections.map((raw) => {
		let clean = prevCache ? prevCache.get(raw) : undefined;
		if (clean === undefined) clean = sanitizeSlideHtml(raw);
		nextCache.set(raw, clean);
		return clean;
	});
	st.sanitizeCache = nextCache;
	// Fold the asset-need flags into the signature: buildSrcdoc injects the KaTeX
	// stylesheet only when the deck has math, and stamps `data-feybon-diagrams` on <html>
	// only when it holds a fence a runtime draws (Mermaid's — the fence names come from the
	// plugin registry, lib/plugins/drawn-probe.mjs). Neither lives where a section patch
	// reaches, so a transition (a deck GAINS or LOSES either) must force a full srcdoc
	// rewrite. (The diagram LIBRARY needs no rewrite any more: the runtime's plugin host loads
	// it when a fence appears.) Both markers are class names DOMPurify keeps and live INSIDE
	// sections, so the sanitized per-section array carries them identically to the old
	// whole-sanitize check.
	const hasDrawn = sections.some((s) => markupHasDrawnFence(s));
	// The plugins whose document stylesheets the deck needs (lib/plugins/plugin-assets.mjs, read from each manifest's `assets`):
	// a deck that gains or loses one needs a rewrite too, since the `<link>` lives in the head.
	const assetsUsed = [...new Set(sections.flatMap((s) => pluginAssetsUsed(s)))];
	// The graph charts' model attributes: a drawn state chart (`data-sc-model`) or any flowchart
	// (`data-fc-model`). Both are data-* attributes DOMPurify keeps.
	const hasDagre = sections.some((s) => s.indexOf('data-sc-model') !== -1 || s.indexOf('data-fc-model') !== -1);
	// What is shown IN A PANE: every class on every pane. The engine composes a pane twin of each
	// rule those classes reach into the sheet it returns (lib/core/pane-css.js), and only for
	// them, so a deck that gains a pane, or changes what a pane holds or how (a modifier), has a
	// different sheet. A section-only patch keeps the old one: a list typed into a pane rendered as bare
	// lines and a chart at the wrong scale until a reload.
	const paneSig = paneLayoutsSig(sections);
	const contentSig =
		sig +
		(assetsUsed.length ? `A:${assetsUsed.join(',')}|` : '') +
		(hasDrawn ? 'M' : '') +
		// Third flag, same reason as the other two: buildSrcdoc injects the dagre engine
		// only for a deck that has a drawn graph chart, so a deck that GAINS or LOSES one
		// must force a full srcdoc rewrite. A section-only patch would leave a
		// newly-typed branching machine without its engine — laid out on the grid, with
		// nothing to say why.
		(hasDagre ? 'D' : '') +
		(paneSig ? `|P:${paneSig}` : '') +
		// The web half of the policy lives in <head>, which a patch never rewrites: the allowed
		// origins AND whether each keeps its subdomain wildcard, which an edit that adds a refused
		// subdomain reference takes away (lib/core/subresource-csp.mjs `webPolicySig`).
		`|W:${webPolicySig([...(opts.webOrigins || [])].sort(), web.blocked)}`;
	const canPatch =
		!fresh &&
		contentSig === st.frameSig &&
		frame.contentDocument?.querySelector('.feybon');
	let patched = false;
	let restyled = false;
	if (canPatch) patched = patchSections(frame, sections, st.lastSections);
	// RESTYLE path (a palette or light/dark flip). The caller's `restyleKey` names what the
	// document's SHAPE depends on — the slide box — and the flags above name its injected
	// assets; when only the rest of the signature moved (the theme, the mode), the live
	// document can take the new look in place: swap the `#feybon-doc` stylesheet and every
	// section in one task, so one paint shows the new theme on the new sections. A full
	// srcdoc write here used to hide the whole deck until the new document fit and its fonts
	// settled, and threw an Edit-view reader who was reading slide 6 back to slide 1.
	//
	// NOT with a drawn fence (Mermaid's): the runtime caches each diagram's SVG with its theme colors
	// baked in (lib/runtime/index.js, "Theme-change caveat"), so a restyled document would
	// keep the old palette in its diagrams. A fresh document is the only honest reset there.
	// …and the web references in the engine CSS. The document's security policy, in <head>,
	// is built from them (`buildSrcdoc`'s `webRefsInCss(css)`), and a restyle swaps the CSS
	// but never the policy — so a theme whose sheet reaches a different web host is a write.
	const cssWeb = remoteRef.webRefsInCss(css).map((b) => String(b?.origin ?? b)).sort().join(' ');
	const restyleSig = restyleKey == null ? null : `${restyleKey}${contentSig.slice(sig.length)}|C:${cssWeb}`;
	// ONLY the document the last write produced. Right after a write, `contentDocument` is
	// still the OUTGOING document until the new one loads; restyling that one left the
	// incoming document on the old theme, and every later keystroke patched on top of it,
	// so the stale theme stuck until the next theme or size change. Found by an independent
	// checker, reproduced in Chromium. A write in flight falls through to a new write.
	const current = frame.contentDocument?.documentElement?.getAttribute('data-feybon-write') === String(st.writeId ?? '');
	if (!patched && !fresh && current && restyleSig != null && restyleSig === st.restyleSig && !hasDrawn) {
		restyled = restyleDocument(frame, sections, docStyleText({ css, mode, geom, ...opts }));
		if (restyled) patched = true;
	}
	let anchor = null;
	if (!patched) {
		// Where the reader is in the document about to be replaced — the first slide still on
		// screen, and how far into it — so the host can open the new one at the same place
		// instead of at slide 1. Read only here, on the rare full write, never per keystroke —
		// and never on a `fresh` write, which is a DIFFERENT deck and opens at its start.
		anchor = fresh ? null : readAnchor(frame);
		// A WRITE STILL IN FLIGHT has no reader's place to read: on Firefox (and once per page elsewhere) the frame is
		// re-inserted for its write (lib/srcdoc-write.js), so until the new document commits it holds an empty
		// about:blank. Keep the place that write was opened at, or a second write in that window would open at slide 1.
		if (!anchor && !fresh && !current && st.writeId) anchor = st.writeAnchor ?? null;
		st.writeAnchor = anchor;
		// WRITE path (first render / theme·mode·size change / deck swap) — NOT the hot
		// path. Sanitize the whole document so buildSrcdoc sees any inter/trailing
		// content splitSections drops, keeping the written srcdoc byte-identical.
		// Stamp the document with this write's id, so the restyle path can tell it from the
		// one it replaces while it loads.
		st.writeId = (st.writeId || 0) + 1;
		// VIRTUAL: write only the slides around where the reader will be (the anchor, or the top)
		// as real sections, every other slide as its placeholder. The first paint then costs a
		// window, not a deck — fully mounted, a 522-slide deck took 8.5s (38s on a 4x-slowed CPU)
		// to show slide 1. The builder is told what the WHOLE deck needs, so no asset or policy
		// decision is made from the window alone. `attachVirtual` takes over the window once the document loads.
		let docHtml = html;
		let deck = null;
		if (virtual && sections.length > 0) {
			const at = anchor?.index ?? 0;
			const w = windowRange(at, at + 1, sections.length, MOUNT_OVERSCAN);
			// `data-lv` on the filmstrip marks the document virtual for its whole life.
			docHtml = virtualHtml(html, (i) => i >= w.lo && i <= w.hi).replace(/(<[a-z]+)((?:\s[^>]*)?\sclass="(?:[^"]*\s)?feybon(?:\s[^"]*)?")/i, '$1 data-lv=""$2');
			deck = { assets: assetsUsed, drawn: hasDrawn, dagre: hasDagre, parts: partsForHtml(html), blocked: web.blocked };
		}
		// `data-feybon-live-media`: the filmstrip is ON SCREEN, so a picture still loading shows the
		// Underpainting (lib/core/image-painting.js). The export capture and Print build with
		// `buildSrcdoc` directly and never set it.
		// writeSrcdoc, not `frame.srcdoc =`: a rewrite keeps Firefox's service worker serving the frame offline (lib/srcdoc-write.js).
		writeSrcdoc(frame, buildSrcdoc({ html: sanitizeSlideHtml(docHtml), css, mode, geom, pluginStyles: true, ...opts, ...(deck ? { deck } : {}) }).replace('<html ', `<html data-feybon-write="${st.writeId}" data-feybon-live-media `));
	}
	st.frameSig = contentSig;
	st.restyleSig = restyleSig;
	st.lastSections = sections;
	return { state: st, count: sections.length, patched, restyled, anchor };
}

// The frame builder too: the Playground page wraps it as `measureDoc` for the measured split's
// hidden frame (src/lib/measured-split.ts), so it is built exactly as this filmstrip's.
export { buildSrcdoc, SCAN_SHELL };
export default { renderDeck, patchSections, restyleDocument, syncVirtual, mountAround, attachVirtual };
