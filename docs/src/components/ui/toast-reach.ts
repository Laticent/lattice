import * as React from 'react';

// WHERE THE TOASTS STAND, and how far they reach up from the bottom of the window. Two readers share it:
// QuickScroll steps its buttons clear of each toast (`toastBoxes`), and an open sheet makes room under the toasts
// (`--toast-reach`, published by the toaster, ui/sonner.tsx (5)).

export type ToastBox = { left: number; top: number; right: number; bottom: number };

/**
 * Every toast on screen, where it SETTLES, not where its entrance has it now: Sonner moves each toast by `transform`
 * (the entrance and its place in the stack), so the layout box sits `--offset` px in from its list's edge,
 * `offsetHeight` tall.
 */
export function toastBoxes(): ToastBox[] {
	const out: ToastBox[] = [];
	for (const t of document.querySelectorAll<HTMLElement>('[data-sonner-toast]')) {
		const list = t.parentElement;
		if (!list || t.dataset.removed === 'true') continue;
		const edge = list.getBoundingClientRect();
		const r = t.getBoundingClientRect();
		const off = Number.parseFloat(t.style.getPropertyValue('--offset')) || 0;
		const h = t.offsetHeight;
		const top = t.dataset.yPosition === 'top' ? edge.top + off : edge.bottom - off - h;
		if (h && r.width) out.push({ left: r.left, top, right: r.right, bottom: top + h });
	}
	return out;
}

/** Sonner's own phone breakpoint: at or under it a toast spans the width (ui/sonner.tsx (5)). Kept here, beside the
 *  toast's geometry, so the toaster and app code (playground/WalkBar.tsx) read one value. */
export const TOAST_PHONE_QUERY = '(max-width: 600px)';
/** A phone held sideways (ui/sonner.tsx (11)). The app's own words for it, `LANDSCAPE_PHONE_QUERY` in lib/use-breakpoint.ts, which a
 *  published kit file cannot read; toast-reach.test.ts holds the two together. */
export const TOAST_SIDEWAYS_QUERY = '(orientation: landscape) and (max-height: 500px) and (pointer: coarse)';

/** The gap between a toast and the sheet content it stands over: the toaster's own 16 px phone inset. */
export const TOAST_REACH_GAP = 16;
export const TOAST_REACH_VAR = '--toast-reach';

/** How far the bottom toasts reach up from the bottom of a `viewportHeight` px fixed layer, gap included; 0 with none
 *  at the bottom. */
export function toastReach(boxes: ToastBox[], viewportHeight: number): number {
	let top = viewportHeight;
	for (const b of boxes) if (b.bottom > viewportHeight / 2) top = Math.min(top, b.top);
	return top < viewportHeight ? Math.ceil(viewportHeight - top + TOAST_REACH_GAP) : 0;
}

/** On <html> while a notice stands narrow at one end of the strip over a sideways phone's keyboard (ui/sonner.tsx (11)): `left` or
 *  `right`. What is open under it ends beside it (ui/tokens.css). */
export const TOAST_SIDE_ATTR = 'data-toast-side';

/** The end of the strip where a notice stands, or null with none there. */
export function toastSide(): string | null {
	const toast = document.querySelector<HTMLElement>('[data-sonner-toast][data-y-position="top"]:is([data-x-position="left"], [data-x-position="right"]):not([data-removed="true"])');
	return toast?.dataset.xPosition ?? null;
}

/** An open sheet: a Radix one (ui/sheet.tsx) or a persistent one (ui/persistent-surface.tsx, the Share sheet). */
const OPEN_SHEET = '[data-slot="sheet-content"][data-state="open"], [data-slot="persistent-surface-box"][data-state="open"]';

/**
 * Bring `el` back into view if the room just made under a toast hid it: only a control inside an open sheet, only when
 * its bottom now sits below what its sheet shows (the sheet's bottom edge less its padding), and only as far as needed
 * (`block: 'nearest'`). A sheet the reader is reading at its top does not move, and nothing moves twice.
 */
function keepInView(el: Element | null): void {
	if (!(el instanceof HTMLElement) || !el.isConnected) return;
	const sheet = el.closest(OPEN_SHEET);
	if (!sheet) return;
	const box = sheet.getBoundingClientRect();
	const shown = box.bottom - (Number.parseFloat(getComputedStyle(sheet).paddingBottom) || 0);
	if (el.getBoundingClientRect().bottom > shown) el.scrollIntoView({ block: 'nearest' });
}

/** Sonner's live region, which holds every toast list; present whether or not a toast is up. */
export const TOASTER_REGION = 'section[aria-label^="Notifications"]';

/**
 * Publish `--toast-reach` on <html> while a toast stands at the bottom, and remove it when none does. An open sheet
 * pads its bottom by it (ui/panel.tsx `TOAST_ROOM`), so its rows and dock end above the toast instead of under it.
 * Read on a toast's arrival, leaving and resize (MutationObserver and ResizeObserver both run before paint, so the
 * sheet has made room by the toast's first frame), and on a window resize.
 */
export function useToastReach(): void {
	React.useEffect(() => {
		if (typeof MutationObserver === 'undefined') return;
		const root = document.documentElement;
		// Sonner's region is mounted with the toaster, whose effects ran before this one, so it is here already.
		const region = document.querySelector(TOASTER_REGION);
		if (!region) return;
		let last = -1;
		// The reach is measured against the fixed layer the toasts and sheets stand in, not `innerHeight`: the two can
		// differ on a real iPhone, and the pad would then come up short by the gap.
		const layer = document.createElement('div');
		layer.setAttribute('aria-hidden', 'true');
		layer.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
		document.body.appendChild(layer);
		// The control the reader last pressed. The room shortens a sheet's scroller from below, and that control can
		// drop under the new edge. Measured: Share's "Download webpage", pressed at the bottom of the sheet, went under the
		// failure toast that says to press it again (share-export-step-bound.spec.ts, every desktop run once the sheet
		// was scrolled to it). Focus alone cannot name it: Share disables the button while it works, which drops focus.
		let pressed: Element | null = null;
		const press = (e: Event) => {
			pressed = e.target instanceof Element ? e.target : null;
		};
		document.addEventListener('pointerdown', press, { capture: true, passive: true });
		let side: string | null = null;
		const read = () => {
			const now = toastSide();
			if (now !== side) {
				side = now;
				if (now) root.setAttribute(TOAST_SIDE_ATTR, now);
				else root.removeAttribute(TOAST_SIDE_ATTR);
			}
			const reach = toastReach(toastBoxes(), layer.getBoundingClientRect().bottom);
			if (reach === last) return;
			const grew = reach > Math.max(last, 0);
			last = reach;
			if (reach > 0) root.style.setProperty(TOAST_REACH_VAR, `${reach}px`);
			else root.style.removeProperty(TOAST_REACH_VAR);
			// Layout already has the new pad, so each check reads it.
			if (!grew) return;
			keepInView(document.activeElement);
			keepInView(pressed);
		};
		const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
		const watch = () => {
			ro?.disconnect();
			for (const t of document.querySelectorAll('[data-sonner-toast]')) ro?.observe(t);
		};
		// Not `style`: Sonner writes it on every pointer move of a swipe, and a stack shift arrives with a toast coming
		// or going, which the list already reports.
		const mo = new MutationObserver((records) => {
			if (records.some((r) => r.type === 'childList')) watch();
			read();
		});
		mo.observe(region, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mounted', 'data-removed', 'data-x-position', 'data-y-position'] });
		// The toaster's own offsets move the toasts with no toast changing: the lift (studio/toast-lift.ts) and the
		// keyboard's top (`--vv-top`) are both written on <html>. Measured: a toast raised over the strip, then Share opened, hid the
		// strip and dropped the toast 150 px, and a reach read before it left that much dead band in the sheet. This
		// read's own write lands here too, and the `last` guard stops it there.
		const own = new MutationObserver(read);
		own.observe(root, { attributes: true, attributeFilter: ['style'] });
		watch();
		read();
		window.addEventListener('resize', read);
		return () => {
			document.removeEventListener('pointerdown', press, { capture: true });
			layer.remove();
			own.disconnect();
			mo.disconnect();
			ro?.disconnect();
			window.removeEventListener('resize', read);
			root.style.removeProperty(TOAST_REACH_VAR);
			root.removeAttribute(TOAST_SIDE_ATTR);
		};
	}, []);
}
