import * as React from 'react';

/**
 * HOLDS THE PAGE STILL UNDER AN OPEN DRAWER OR DIALOG ON A TOUCH SCREEN (owner, #4421). The Studio's page cannot scroll
 * (studio.astro: `html, body { height: 100%; overflow: hidden }`), so when a field in a sheet takes focus iOS moves the
 * visual viewport and nothing else, and `--kb` places the sheet right. On an ordinary scrolling page iOS scrolls the
 * document instead, and can shrink the layout viewport too: the owner's iPhone read `innerHeight` 349 and `scrollY` 302 on
 * a reopened drawer, so the backdrop stopped short and the sheet was placed from a page that had moved. Radix's scroll
 * lock (`react-remove-scroll`: `overflow: hidden` and blocked touchmove) does not stop that scroll. So while a drawer or
 * dialog is open on a touch screen, the body is pinned where it was (`position: fixed` at minus the scroll) and the page
 * is put back on close: the standard fix (Vaul's `usePositionFixed` does the same). A page whose root cannot scroll, like
 * the Studio's, is left alone, and so is a mouse or trackpad, where the lock already holds. Refcounted: a dialog opened
 * over a drawer pins once.
 */
let pinRefs = 0;
let unpinPage: (() => void) | null = null;
const PINNED = ['position', 'top', 'left', 'right', 'width'];

function pinPage(): (() => void) | null {
	if (getComputedStyle(document.documentElement).overflowY === 'hidden' || window.matchMedia?.('(hover: hover) and (pointer: fine)').matches)
		return null;
	const { style } = document.body;
	const { scrollX: x, scrollY: y } = window;
	const saved = PINNED.map((prop) => [prop, style.getPropertyValue(prop), style.getPropertyPriority(prop)]);
	// `important`: Radix's scroll lock writes `body[data-scroll-locked] { position: relative !important }`
	// (react-remove-scroll-bar), which beats a plain inline style; an inline `!important` beats it (Vaul does the same).
	const pinned = ['fixed', `${-y}px`, `${-x}px`, '0', '100%'];
	PINNED.forEach((prop, i) => {
		style.setProperty(prop, pinned[i], 'important');
	});
	return () => {
		// An empty value removes the property, so a body with no inline style of its own is left with none.
		for (const [prop, value, priority] of saved) style.setProperty(prop, value, priority);
		// `instant`: a page with `scroll-behavior: smooth` (the docs site's landing.css) would glide back into place.
		window.scrollTo({ left: x, top: y, behavior: 'instant' });
	};
}

export function usePagePin(active: boolean): void {
	React.useEffect(() => {
		if (!active) return;
		if (!pinRefs++) unpinPage = pinPage();
		return () => {
			pinRefs -= 1;
			if (!pinRefs) {
				unpinPage?.();
				unpinPage = null;
			}
		};
	}, [active]);
}
