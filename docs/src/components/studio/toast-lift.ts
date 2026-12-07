/**
 * Keep the Studio's toasts off the slide strip (#3782 A5).
 *
 * Toasts sit bottom-right on desktop and tablet (ui/sonner.tsx (5)), and the slide strip sits at the bottom of the
 * preview pane, so a toast covers the strip's last pills and its New slide door: measured at 1440, 1280, 1024 and 820
 * (it was the first pill when toasts sat bottom-center, #3782 A5). Phones put toasts at the top, where no lift applies. The
 * strip publishes how far its stack (StudioShell §THE STRIP STACK: the row, a notice standing on it, and the
 * New slide door floating above it) reaches up from the bottom of the window as `--studio-toast-lift`, and the
 * Studio's toaster adds it to its bottom offset (StudioShell `<Toaster offset>`). The door counts because a
 * phone's toast spans the width: lifted over the row alone, it covered the door. Measured, not a constant:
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

/** The box that `el` and whatever floats out of it (its direct children with a size) fill together. */
function reach(el: HTMLElement): { top: number; height: number; width: number } {
	const own = el.getBoundingClientRect();
	let top = own.top;
	for (const child of el.children) {
		const r = child.getBoundingClientRect();
		if (r.height > 0 && r.width > 0) top = Math.min(top, r.top);
	}
	return { top, height: own.height, width: own.width };
}

/**
 * Publish the lift for `el` and what floats out of it on the root, and keep it current. Returns the stop.
 * `strip` is what a covering sheet marks (it hides the row, not the stack), so coverage is read from it.
 */
export function liftToastsOver(el: HTMLElement, strip: HTMLElement = el): () => void {
	const root = document.documentElement;
	const apply = () => {
		const covered = strip.closest('[aria-hidden="true"], [inert]') != null;
		const lift = covered ? null : toastLift(reach(el), window.innerHeight);
		if (lift == null) root.style.removeProperty(TOAST_LIFT_VAR);
		else root.style.setProperty(TOAST_LIFT_VAR, `${lift}px`);
	};
	apply();
	const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(apply);
	ro?.observe(el);
	// A sheet opening over the strip changes no size; it marks what it covers.
	const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(apply);
	mo?.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-hidden', 'inert'] });
	// A door or notice arriving on the strip changes the stack's reach, not its own size.
	mo?.observe(el, { childList: true });
	window.addEventListener('resize', apply);
	return () => {
		ro?.disconnect();
		mo?.disconnect();
		window.removeEventListener('resize', apply);
		root.style.removeProperty(TOAST_LIFT_VAR);
	};
}
