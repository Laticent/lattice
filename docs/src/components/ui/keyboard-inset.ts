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
 * Where the visible area starts, in the layout viewport's coordinates: `visualViewport.offsetTop`, published as
 * `--toast-vv-top` while `active` (a phone with a field focused, so its keyboard up), and removed on stop. With the
 * keyboard up a phone's toast stands at the top (owner, 2026-12-19, event bf13810e; ui/sonner.tsx (5)), and iOS may
 * scroll the visible area down under the keyboard: a fixed element stands on the layout viewport (the owner's iPhone
 * showed a bottom toast behind the keys, 612fe13), so the toast's top offset adds this or it would sit above the screen.
 */
export const TOAST_VV_TOP_VAR = '--toast-vv-top';

export function useToastViewportTop(active: boolean): void {
	React.useEffect(() => {
		const vv = typeof window === 'undefined' ? null : window.visualViewport;
		if (!active || !vv) return;
		const root = document.documentElement;
		const read = () => root.style.setProperty(TOAST_VV_TOP_VAR, `${Math.max(0, Math.round(vv.offsetTop))}px`);
		read();
		vv.addEventListener('resize', read);
		vv.addEventListener('scroll', read);
		return () => {
			vv.removeEventListener('resize', read);
			vv.removeEventListener('scroll', read);
			root.style.removeProperty(TOAST_VV_TOP_VAR);
		};
	}, [active]);
}
