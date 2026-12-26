// link-press — a tap, a click and a hover on a link in a slide frame that takes no pointer events (the Studio's
// preview, Present). The frame is `pointer-events: none` so the pane's gesture controller owns swipe, pinch and pan
// (preview-zoom.ts); this module reads the link verbs on the same pane WITHOUT taking any gesture from it. A
// press-and-hold is link-hold-host.js's; both draw the one bubble every page shares (link-tip.js).
//
// What a tap does depends on what the reader is doing (owner, 2026-12-23, "Edit shows, present opens";
// engineering/decisions/2026-12-23-link-gesture-model.md):
//   - `show` (the preview someone is writing): a tap or a click shows the address with **Open**; Open opens it.
//     A Ctrl-, Cmd-, Shift- or Alt-click opens at once, the editors' one-step path.
//   - `open` (Present): a tap or a click opens at once, as every slideshow does.
// A link to another slide moves the deck at once in both: it never leaves the deck. Opening is #4352's one rule
// (lib/core/link-open.mjs `openLinkHref`). The browser sends a click only for a tap, never for a swipe or a pinch,
// so a swipe that starts on a link still turns the slide.
//
// One hit-test per animation frame at most for the hover, and none at rest: no observers, no layer over the slide.
// Measured against per-link hit boxes and a real-link overlay: engineering/decisions/2026-12-20-preview-link-taps.md.

import { COLLAGE_TAP_SLOP } from '../../../lib/core/collage-tap.mjs';
import { guardHandOff, handOffLink, openLinkHref, tapShowsAddress } from '../../../lib/core/link-open.mjs';
import { linkAt, linkLabel } from './link-host.js';
import { hideLinkTip, linkTipShown, showLinkTip } from './link-tip.js';

// At load, before any live room joins: a mail or phone hand-off must not look like the page leaving (link-open.mjs
// `guardHandOff`). Chromium runs a window's `beforeunload` listeners in the order they were added, capture or not, so
// the guard has to be first; this module is in the Studio's eager bundle, and the live session loads later, on demand.
if (typeof window !== 'undefined') guardHandOff(window);

export interface LinkPressOptions {
	/** The live slide frame. */
	frame: () => HTMLIFrameElement | null | undefined;
	/** `show`: a tap shows the address with Open (the preview someone is writing). `open`: a tap opens (Present). */
	mode: 'show' | 'open';
	/**
	 * The slide's box. A panel open on the same pane (the Studio's chat draft, a file preview) sits OVER the slide: a
	 * click or a hover on it is the panel's, never the hidden link's. Only the bare pane and this box are the slide.
	 */
	slideArea?: () => Element | null | undefined;
	/** A slide link (`#3`): move the deck. Given the id after `#`. */
	onSlide?: (id: string) => void;
	/** The slide index the reader is on, so a tap while the frame still shows the last slide does nothing. */
	expect?: () => number | undefined;
	/** Run this module's own hover loop. Off where the host already runs one and calls `hoverAt` from it. */
	hover?: boolean;
	/** Refuse every verb while true (an overview or a dialog owns the input). */
	inert?: () => boolean;
}

export interface LinkPressHandle {
	/** Is this event target the slide (the bare pane or the slide box), rather than a panel over it? */
	onSlide(target: EventTarget | null): boolean;
	/** One hover hit-test at a viewport point (null: the pointer left). True when it is over a link. */
	hoverAt(x: number | null, y: number | null): boolean;
	/** Put the bubble away: a slide change, a zoom, a close. */
	hide(): void;
	dispose(): void;
}

type Hit = NonNullable<ReturnType<typeof linkAt>>;

export function attachLinkPress(surface: HTMLElement, opts: LinkPressOptions): LinkPressHandle {
	const off = () => opts.inert?.() === true;
	const onSlide = (t: EventTarget | null) => t === surface || Boolean(t instanceof Node && opts.slideArea?.()?.contains(t));
	const hit = (x: number, y: number) => linkAt(opts.frame(), x, y, opts.expect?.());
	const go = (h: Hit) => {
		if (openLinkHref(h.href, { win: window, onSlide: opts.onSlide }) === 'handoff') handOffLink(h.href);
	};

	// The bubble this module put up, and whether it carries Open (a tap's) or is a hover's passing look. A hover never
	// replaces a tap's bubble: the reader is about to press its Open.
	let shown: 'tap' | 'hover' | null = null;
	let hoverKey = '';
	const hide = () => {
		if (shown && linkTipShown()) hideLinkTip();
		shown = null;
		hoverKey = '';
	};

	// ── Tap and click ────────────────────────────────────────────────────────────────────────────────────────────
	let pressAt: { x: number; y: number } | null = null;
	const onDown = (e: PointerEvent) => {
		pressAt = { x: e.clientX, y: e.clientY };
		if (shown === 'tap') shown = null; // link-hold-host.js puts the bubble away on any press on the pane
	};
	const onClick = (e: MouseEvent) => {
		// `detail` 0 is a click no finger or button made (a script's, or a key's on a focused control): never a tap.
		if (off() || e.defaultPrevented || e.button !== 0 || e.detail === 0 || !onSlide(e.target)) return;
		const p = pressAt;
		pressAt = null;
		// The end of a drag is not a tap (a mouse fires `click` when a press ends anywhere in the same element).
		if (p && Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > COLLAGE_TAP_SLOP) return;
		const h = hit(e.clientX, e.clientY);
		if (!h) return;
		e.preventDefault();
		if (h.kind === null) return; // a refused address is taken, and opens nothing
		// Present opens; so do a slide link and any modifier click, as #4352's rule opens every modifier click.
		if (opts.mode === 'open' || !tapShowsAddress(e, h.kind)) {
			hide();
			go(h);
			return;
		}
		const label = linkLabel(h);
		if (!label) return;
		showLinkTip(label, e.clientX, e.clientY, { open: () => go(h) });
		shown = 'tap';
	};

	// ── Hover (mouse): the address, as a browser's status line shows it ──────────────────────────────────────────
	let cursorSet = false;
	// The bubble without Open, re-shown only when the link under the pointer changes, not on every move across it;
	// it never replaces a tap's bubble.
	const hoverTip = (h: ReturnType<typeof hit>, x: number, y: number) => {
		if (shown === 'tap') return;
		const label = h && h.kind !== null ? linkLabel(h) : '';
		if (!h || !label) {
			if (shown === 'hover') hide();
			return;
		}
		const key = `${h.href}@${Math.round(h.rect.left)},${Math.round(h.rect.top)}`;
		if (key === hoverKey && linkTipShown()) return;
		showLinkTip(label, x, y);
		shown = 'hover';
		hoverKey = key;
	};
	const setCursor = (over: boolean) => {
		if (over === cursorSet) return;
		surface.style.cursor = over ? 'pointer' : '';
		cursorSet = over;
	};
	const hoverAt = (x: number | null, y: number | null) => {
		const h = x === null || y === null || off() ? null : hit(x, y);
		const over = Boolean(h && h.kind !== null);
		if (x === null || y === null) {
			if (shown === 'hover') hide();
		} else hoverTip(h, x, y);
		if (opts.hover) setCursor(over);
		return over;
	};
	let hov: { x: number; y: number } | null = null;
	let raf = 0;
	const onMove = (e: PointerEvent) => {
		if (e.pointerType !== 'mouse') return;
		if (!onSlide(e.target)) {
			hov = null;
			hoverAt(null, null);
			return;
		}
		hov = { x: e.clientX, y: e.clientY };
		if (raf) return;
		raf = requestAnimationFrame(() => {
			raf = 0;
			if (hov) hoverAt(hov.x, hov.y);
		});
	};
	const onLeave = (e: PointerEvent) => {
		if (e.pointerType !== 'mouse') return;
		hov = null;
		hoverAt(null, null);
	};

	surface.addEventListener('pointerdown', onDown, true);
	surface.addEventListener('click', onClick);
	if (opts.hover) {
		surface.addEventListener('pointermove', onMove);
		surface.addEventListener('pointerleave', onLeave);
	}
	return {
		onSlide,
		hoverAt,
		hide,
		dispose() {
			surface.removeEventListener('pointerdown', onDown, true);
			surface.removeEventListener('click', onClick);
			surface.removeEventListener('pointermove', onMove);
			surface.removeEventListener('pointerleave', onLeave);
			if (raf) cancelAnimationFrame(raf);
			if (cursorSet) surface.style.cursor = '';
			hide();
		},
	};
}
