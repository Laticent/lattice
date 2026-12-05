/**
 * Keep the Studio's toasts off the slide strip (#3782 A5).
 *
 * Toasts sit bottom-center (ui/sonner.tsx (5)), and the slide strip sits at the bottom of the preview pane,
 * so a toast covered the first slide's pill: measured at 1440 and 820 px on a first open of Coach. The
 * strip publishes how far its row reaches up from the bottom of the window as `--studio-toast-lift`, and the
 * Studio's toaster adds it to its bottom offset (StudioShell `<Toaster offset>`). Measured, not a constant:
 * a strip that is mounted but hidden (Read) has no size and lifts nothing, and a strip that is not at the
 * bottom of the window lifts only by what it covers there. A strip under a modal sheet (the phone's Coach)
 * keeps its size, so the sheet's `aria-hidden` on everything behind it counts as hidden too: lifted there,
 * the toast covered the sheet's own buttons instead.
 */

export const TOAST_LIFT_VAR = '--studio-toast-lift';

/** How far a box reaching `top` px down a `viewportHeight` px window covers the window's bottom; null for a box with no size. */
export function toastLift(rect: { top: number; height: number; width: number }, viewportHeight: number): number | null {
	if (rect.height <= 0 || rect.width <= 0) return null;
	const lift = Math.round(viewportHeight - rect.top);
	return lift > 0 ? lift : null;
}

/** Publish `el`'s lift on the root, and keep it current as `el` or the window resizes. Returns the stop. */
export function liftToastsOver(el: HTMLElement): () => void {
	const root = document.documentElement;
	const apply = () => {
		const covered = el.closest('[aria-hidden="true"], [inert]') != null;
		const lift = covered ? null : toastLift(el.getBoundingClientRect(), window.innerHeight);
		if (lift == null) root.style.removeProperty(TOAST_LIFT_VAR);
		else root.style.setProperty(TOAST_LIFT_VAR, `${lift}px`);
	};
	apply();
	const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
	ro?.observe(el);
	// A sheet opening over the strip changes no size; it marks what it covers.
	const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(apply);
	mo?.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-hidden', 'inert'] });
	window.addEventListener('resize', apply);
	return () => {
		ro?.disconnect();
		mo?.disconnect();
		window.removeEventListener('resize', apply);
		root.style.removeProperty(TOAST_LIFT_VAR);
	};
}
