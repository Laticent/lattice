import * as React from 'react';

// The software keyboard's inset (`--kb`) and the visible height (`--vvh`), from `visualViewport`, behind ONE refcounted
// listener. Moved out of ui/panel.tsx (2026-12-18) so the toaster (ui/sonner.tsx) shares it without pulling the panel
// module into a route's eager JS; panel.tsx re-exports it, and its notes there say why it is refcounted.

let kbRefs = 0;
let kbStop: (() => void) | null = null;

function startKeyboardInset(): (() => void) | null {
	const vv = window.visualViewport;
	if (!vv) return null;
	const root = document.documentElement;
	const read = () => {
			// Clamp at 0: the delta also moves a few px as the URL bar animates, and
			// iOS rubber-banding can report a viewport TALLER than innerHeight — a
			// negative inset would GROW the sheet past its cap.
			const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
			root.style.setProperty('--kb', `${Math.round(kb)}px`);
			// The VISIBLE height. `dvh` is not a substitute: with the keyboard up iOS still
			// reports a dvh spanning the area behind the URL bar, so a sheet sized from it
			// and pinned to `bottom: var(--kb)` puts its own TOP underneath that bar —
			// measured on a real iPhone 15 Pro, where the Library's header and the command
			// palette's title were both invisible while typing. Sizing from the visual
			// viewport puts the top at `offsetTop + inset`: the top of what is actually
			// visible, whatever chrome is showing.
			root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
		};
	read();
	vv.addEventListener('resize', read);
	vv.addEventListener('scroll', read);
	return () => {
		vv.removeEventListener('resize', read);
		vv.removeEventListener('scroll', read);
		// REMOVE, not zero: a stale `--kb` would shrink every later sheet by a
		// keyboard that has closed, with nothing on screen to explain it. Same for
		// `--vvh`, whose :root fallback (100dvh) is the right answer once no sheet is
		// open and nothing is publishing a measured value.
		root.style.removeProperty('--kb');
		root.style.removeProperty('--vvh');
	};
}

export function useKeyboardInset(active: boolean): void {
	React.useEffect(() => {
		if (!active || typeof window === 'undefined') return;
		kbRefs += 1;
		if (kbRefs === 1) kbStop = startKeyboardInset();
		return () => {
			kbRefs -= 1;
			if (kbRefs === 0) {
				kbStop?.();
				kbStop = null;
			}
		};
	}, [active]);
}

/**
 * How much of a `position: fixed` layer's bottom the visual viewport does not show: the keyboard, measured on the
 * layer itself. `--kb` subtracts the visual viewport from `innerHeight`, which assumes the fixed layer is exactly
 * `innerHeight` tall. A real iPhone showed the toast behind the keyboard in Compose with `--kb` in its offset
 * (owner, 2026-12-19, event 54526bef, on #4328 at 612fe13), so that assumption is not safe for the toaster. This takes
 * the layer's height from a probe on the layer (`top: 0; bottom: 0`), so it holds whichever coordinates the browser
 * gives rects, and wherever its fixed layer ends. Where the layer IS `innerHeight` tall it equals `--kb`.
 */
export function hiddenFloor(layerHeight: number, offsetTop: number, visibleHeight: number): number {
	return Math.max(0, Math.round(layerHeight - offsetTop - visibleHeight));
}

export const TOAST_KB_VAR = '--toast-kb';

/**
 * Publish `--toast-kb` (`hiddenFloor` of the toaster's own fixed layer) while `active`, re-read on every visual viewport
 * resize or scroll and window resize; removed on stop. The toaster's phone offset stands on it (ui/sonner.tsx (5),
 * studio/toast-lift.ts `LIFTED_MOBILE_OFFSET`).
 */
export function useToastKeyboardInset(active: boolean): void {
	React.useEffect(() => {
		const vv = typeof window === 'undefined' ? null : window.visualViewport;
		if (!active || !vv) return;
		const root = document.documentElement;
		const probe = document.createElement('div');
		probe.setAttribute('aria-hidden', 'true');
		probe.dataset.toastFloorProbe = '';
		probe.style.cssText = 'position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none';
		document.body.appendChild(probe);
		const read = () => root.style.setProperty(TOAST_KB_VAR, `${hiddenFloor(probe.getBoundingClientRect().height, vv.offsetTop, vv.height)}px`);
		read();
		vv.addEventListener('resize', read);
		vv.addEventListener('scroll', read);
		window.addEventListener('resize', read);
		return () => {
			vv.removeEventListener('resize', read);
			vv.removeEventListener('scroll', read);
			window.removeEventListener('resize', read);
			probe.remove();
			root.style.removeProperty(TOAST_KB_VAR);
		};
	}, [active]);
}
