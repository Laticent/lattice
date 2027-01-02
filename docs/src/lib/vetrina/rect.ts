// Boxes on the page, as the stage and its caption bar both measure them.

/** The minimum a rect has to be for the pure geometry helpers below — so `gestureRest` can be
 *  called with a plain object in a test, or with a real `DOMRect` at runtime. */
export interface RectLike {
	left: number;
	top: number;
	width: number;
	height: number;
}

/** Right/bottom of a `RectLike`, without requiring a real `DOMRect`. */
export const r2 = (r: RectLike) => ({ right: r.left + r.width, bottom: r.top + r.height });

/** An element's viewport box as a `RectLike`, or null when it paints nothing. A zero-area box
 *  is NOT an occluder — a hidden caption, or a `scrim` whose gradient has not been laid out
 *  yet, must not make a reveal dodge empty space. */
export const rectOf = (el: HTMLElement | null | undefined): RectLike | null => {
	if (!el || typeof el.getBoundingClientRect !== 'function') return null;
	const r = el.getBoundingClientRect();
	return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
};

/** The smallest box containing both, skipping nulls. */
export const unionRect = (a: RectLike | null, b: RectLike | null): RectLike | null => {
	if (!a) return b;
	if (!b) return a;
	const left = Math.min(a.left, b.left);
	const top = Math.min(a.top, b.top);
	return { left, top, width: Math.max(r2(a).right, r2(b).right) - left, height: Math.max(r2(a).bottom, r2(b).bottom) - top };
};
