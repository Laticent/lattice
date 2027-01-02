/**
 * lib/core/tap-wobble — a finger that moves a little is still tapping.
 *
 * Safari on iOS sends no `click` after a `touchmove` somebody stopped with `preventDefault`. So a surface that stops a
 * finger's moves (a scroll lock, a full-screen photo) must leave the small ones alone, or its buttons miss taps.
 *
 * The collage photo viewer uses it (collage-lightbox.mjs), in the Studio and in the exported player. The site's sheets,
 * dialogs, menus and selects follow the same rule from their own file, docs/src/components/ui/tap-wobble.ts: the UI kit may
 * import nothing outside itself, and this package nothing from the site. tap-wobble.test.tsx there runs both through the
 * same touches and fails if they differ. The player inlines `createTapWobble` with `.toString()`, so it must close over
 * nothing here. Pure: no DOM, no imports.
 */

/** How far one finger may move and still be tapping, in pixels of the screen: on a page pinched to twice its size that is
 *  half as many CSS pixels. Any more, and the browser starts to pan before the page hears a move, and cannot be stopped.
 *  iOS 26.5's Simulator clicks at 8 and not at 10. */
export const TAP_WOBBLE = 8;

/**
 * One touch, followed from the finger landing to its last move.
 * @param {number} limit  `TAP_WOBBLE`
 * @returns {{ down: (touches: ArrayLike<{clientX:number,clientY:number}>) => void,
 *   still: (touches: ArrayLike<{clientX:number,clientY:number}>, scale?: number) => boolean }}
 *   `still` says whether this move is part of a tap. Once it says no, it says no until the next `down`: a finger that left
 *   the spot is dragging, even if it comes back. Two fingers are never a tap.
 */
export function createTapWobble(limit) {
	var from = null;
	return {
		down: (touches) => {
			from = touches.length === 1 ? [touches[0].clientX, touches[0].clientY] : null;
		},
		still: (touches, scale) => {
			if (from && (touches.length !== 1 || Math.hypot(touches[0].clientX - from[0], touches[0].clientY - from[1]) * (scale || 1) > limit)) from = null;
			return from !== null;
		},
	};
}
