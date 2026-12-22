import * as React from 'react';

// Two hooks for a drawer or dialog on a touch screen. Their work lives in ui/touch-overlay-phone.ts and loads when one
// opens, because the site header mounts the kit sheet on every docs page (#4421 route budget). So the work can arrive after
// iOS has already scrolled the page to a focused field (a search dialog focuses its field on open): the scroll position is
// read HERE, as the overlay opens, and handed to the pin.

type Work = typeof import('./touch-overlay-phone');
let loading: Promise<Work> | undefined;
/** Loads the work once. A test awaits it to know a hook that started loading has acted. */
export const touchWork = () => {
	loading ??= import('./touch-overlay-phone');
	return loading;
};

function useTouchWork(active: boolean, start: (m: Work, x: number, y: number) => () => void): void {
	React.useEffect(() => {
		if (!active) return;
		const { scrollX: x, scrollY: y } = window;
		let undo: (() => void) | undefined;
		let gone = false;
		touchWork().then((m) => {
			if (!gone) undo = start(m, x, y);
		});
		return () => {
			gone = true;
			undo?.();
		};
	}, [active, start]);
}

const pin = (m: Work, x: number, y: number) => m.holdStill(x, y);
const hold = (m: Work) => m.holdTaps();

/** While `active`, pins a scrolling page where it was from the first field that takes focus, on a touch screen only: with a mouse Radix's scroll lock holds, and
 *  the pin does nothing. A tapped field also takes focus without iOS sliding the view to it (touch-overlay-phone.ts
 *  `holdStill`). */
export function usePagePin(active: boolean): void {
	useTouchWork(active, pin);
}

/** Holds a phone sheet still through the tap that ends the typing (touch-overlay-phone.ts `holdTaps`). With a mouse too: a
 *  narrow window's drawer changes its layout on blur the same way. */
export function useSheetTapHold(active: boolean): void {
	useTouchWork(active, hold);
}
