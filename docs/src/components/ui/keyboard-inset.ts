import * as React from 'react';
import { finePointer, isTextField } from '@/components/ui/focus-return';

// The software keyboard's inset (`--kb`) and the visible height (`--vvh`), from `visualViewport`, behind ONE refcounted
// listener. Moved out of ui/panel.tsx (2026-12-18) so the toaster (ui/sonner.tsx) shares it without pulling the panel
// module into a route's eager JS; panel.tsx re-exports it, and its notes there say why it is refcounted.

/**
 * THE KEYBOARD INSIDE A FRAME. A page in an iframe is never told about the software keyboard: its `visualViewport` is the
 * frame, which does not change, so a dialog stayed centered with its buttons under the keys (owner's iPhone, a page shown
 * inside an app, #4519). There, while a text field has focus on a touch screen and the frame fills most of the screen,
 * assume a keyboard of this share of the frame: 328 of 736px measured on that iPhone. A guess, so only where
 * nothing can be measured.
 */
const FRAMED_KEYBOARD = 0.46;
function framedKeyboard(height: number): number {
	if (window.parent === window || finePointer() || height < window.screen.height * 0.6) return 0;
	const at = document.activeElement;
	return at instanceof HTMLElement && isTextField(at) ? height * FRAMED_KEYBOARD : 0;
}

let kbRefs = 0;
let kbStop: (() => void) | null = null;

function startKeyboardInset(): (() => void) | null {
	const vv = window.visualViewport;
	if (!vv) return null;
	const root = document.documentElement;
	// A variable on <html> is inherited, so writing one restyles the whole page.
	const clear = () => {
		for (const name of ['--kb', '--vvh', '--vv-top']) if (root.style.getPropertyValue(name)) root.style.removeProperty(name);
	};
	const read = () => {
			// A pinch zoom shrinks the visual viewport too, and it is not a keyboard: read as one, it shrank an open dialog and
			// dragged it along as the person panned (#4421). Zoomed in, the height is scaled back to the page's own pixels and
			// the offset, which is then the pan, is dropped; a keyboard over a zoomed page still counts.
			const zoomed = vv.scale > 1;
			const seen = zoomed ? vv.height * vv.scale : vv.height;
			const height = seen - (seen >= window.innerHeight - 1 ? framedKeyboard(seen) : 0);
			const top = zoomed ? 0 : vv.offsetTop;
			// Clamp at 0: the delta also moves a few px as the URL bar animates, and
			// iOS rubber-banding can report a viewport TALLER than innerHeight — a
			// negative inset would GROW the sheet past its cap.
			// From the page's real height, not `innerHeight` alone: when iOS slides the view down to a field, it takes the
			// slide off `innerHeight` too (651 read 597, then 469, on the owner's iPhone, #4421), so subtracting `offsetTop`
			// as well counted the slide twice and the drawer stood that far below the keyboard's top. `clientHeight` keeps
			// the whole height; `innerHeight` is the larger one while Safari's toolbar is tucked away.
			const kb = Math.max(0, Math.max(window.innerHeight, root.clientHeight) - height - top);
			// AT REST, PUBLISH NOTHING. With no keyboard and no slide the :root fallbacks (0px, 100dvh, 0px: ui/tokens.css)
			// already say what is measured here, and every phone panel paid a restyle of the app on opening to repeat them.
			if (Math.round(kb) === 0 && Math.round(top) <= 0 && Math.round(height) === Math.round(window.innerHeight)) return clear();
			root.style.setProperty('--kb', `${Math.round(kb)}px`);
			// The VISIBLE height. `dvh` is not a substitute: with the keyboard up iOS still
			// reports a dvh spanning the area behind the URL bar, so a sheet sized from it
			// and pinned to `bottom: var(--kb)` puts its own TOP underneath that bar —
			// measured on a real iPhone 15 Pro, where the Library's header and the command
			// palette's title were both invisible while typing. Sizing from the visual
			// viewport puts the top at `offsetTop + inset`: the top of what is actually
			// visible, whatever chrome is showing.
			root.style.setProperty('--vvh', `${Math.round(height)}px`);
			// Where the visible area starts in the layout viewport: iOS scrolls it down under the keyboard while a fixed
			// element stays put, so a phone's top-center toast stands under it (ui/sonner.tsx (5)).
			root.style.setProperty('--vv-top', `${Math.max(0, Math.round(top))}px`);
		};
	read();
	const framed = window.parent !== window;
	// A tap that ends the typing must land before the surface moves back, as it does when a real keyboard slides away.
	let settle = 0;
	const onFocus = (e: FocusEvent) => {
		window.clearTimeout(settle);
		settle = window.setTimeout(read, e.type === 'focusin' ? 0 : 300);
	};
	if (framed) for (const type of ['focusin', 'focusout'] as const) document.addEventListener(type, onFocus);
	vv.addEventListener('resize', read);
	vv.addEventListener('scroll', read);
	return () => {
		vv.removeEventListener('resize', read);
		vv.removeEventListener('scroll', read);
		window.clearTimeout(settle);
		for (const type of ['focusin', 'focusout'] as const) document.removeEventListener(type, onFocus);
		// REMOVE, not zero: a stale `--kb` would shrink every later sheet by a
		// keyboard that has closed, with nothing on screen to explain it. Same for
		// `--vvh`, whose :root fallback (100dvh) is the right answer once no sheet is
		// open and nothing is publishing a measured value.
		clear();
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
