import * as React from 'react';

// Two hooks for a drawer or dialog on a touch screen. Their work lives in ui/touch-overlay-phone.ts and loads only when it
// is needed, because the site header mounts the kit sheet on every docs page, where a mouse user would otherwise download
// it (#4421 route budget). So the work can arrive after iOS has already scrolled the page to a focused field (a search
// dialog focuses its field on open): the scroll position is read HERE, as the overlay opens, and handed to the pin.

const touch = () => !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

let loading: Promise<typeof import('./touch-overlay-phone')> | undefined;
/** Loads the work once. A test awaits it to know a hook that started loading has acted. */
export const touchWork = () => {
	loading ??= import('./touch-overlay-phone');
	return loading;
};

function useTouchWork(active: boolean, start: (m: typeof import('./touch-overlay-phone'), x: number, y: number) => () => void, touchOnly = false): void {
	React.useEffect(() => {
		if (!active || (touchOnly && !touch())) return;
		let undo: (() => void) | undefined;
		let gone = false;
		const { scrollX: x, scrollY: y } = window;
		touchWork().then((m) => {
			if (!gone) undo = start(m, x, y);
		});
		return () => {
			gone = true;
			undo?.();
		};
	}, [active, start, touchOnly]);
}

// The pin is for a touch screen only (a mouse page keeps Radix's scroll lock, which holds there). The tap hold is not: a
// narrow window with a mouse changes the drawer's layout on blur too, so it runs wherever the caller asks.
const pin = (m: typeof import('./touch-overlay-phone'), x: number, y: number) => m.pinPage(x, y);
const hold = (m: typeof import('./touch-overlay-phone')) => m.holdTaps();

/** Pins a scrolling page where it was while `active`, on a touch screen (touch-overlay-phone.ts `pinPage`). */
export function usePagePin(active: boolean): void {
	useTouchWork(active, pin, true);
}

/** Holds a phone sheet still through the tap that ends the typing (touch-overlay-phone.ts `holdTaps`). */
export function useSheetTapHold(active: boolean): void {
	useTouchWork(active, hold);
}
