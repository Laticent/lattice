import * as React from 'react';

// Two hooks for a drawer or dialog on a touch screen. Their work lives in ui/touch-overlay-phone.ts and loads when one
// opens, because the site header mounts the kit sheet on every docs page (#4421 route budget). So the work can arrive after
// iOS has already scrolled the page to a focused field (a search dialog focuses its field on open): the scroll position is
// read HERE, as the overlay opens, and handed on.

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

const still = (m: Work, x: number, y: number) => m.holdStill(x, y);
const hold = (m: Work) => m.holdTaps();

/** While `active`, keeps the page still behind typing on a touch screen: a tapped field takes focus without iOS sliding the
 *  view to it, and if typing moved the page all the same, it goes back when the overlay closes. With a mouse Radix's scroll
 *  lock holds, and this does nothing (touch-overlay-phone.ts `holdStill`). */
export function usePageHold(active: boolean): void {
	useTouchWork(active, still);
}

/** Holds a phone sheet still through the tap that ends the typing (touch-overlay-phone.ts `holdTaps`). With a mouse too: a
 *  narrow window's drawer changes its layout on blur the same way. */
export function useSheetTapHold(active: boolean): void {
	useTouchWork(active, hold);
}
