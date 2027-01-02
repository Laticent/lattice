/**
 * Keep the Studio's toasts off the slide strip (#3782 A5) and the floating New slide door.
 *
 * Toasts sit bottom-right on desktop and tablet (ui/sonner.tsx (5)), and the slide strip sits at the bottom of the
 * preview pane, so a toast covers the strip's last pills and its New slide door: measured at 1440, 1280, 1024 and 820
 * (it was the first pill when toasts sat bottom-center, #3782 A5). A phone's toasts sit bottom-center too (2026-12-18). The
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

/**
 * The toaster offsets that read the lift, for every toaster with something at the bottom to clear (the Studio, the
 * Playground's walk bar). Desktop and tablet stand 24 px above it; a phone 16 px above the tallest of it, the home
 * indicator (with the keyboard up, a phone's toast stands at the top instead: ui/sonner.tsx (5)).
 */
export const LIFTED_OFFSET = { bottom: `calc(24px + var(${TOAST_LIFT_VAR}, 0px))` };
export const LIFTED_MOBILE_OFFSET = { bottom: `calc(16px + max(env(safe-area-inset-bottom, 0px), var(${TOAST_LIFT_VAR}, 0px)))` };

/** How far a box reaching `top` px down a `viewportHeight` px window covers the window's bottom; null for a box with no size, and for
 *  one that reaches the window's top: it stands beside the toast, not under it (the Playground's walk bar on a phone held
 *  sideways), and lifting by it would push the toast out of view. */
export function toastLift(rect: { top: number; height: number; width: number }, viewportHeight: number): number | null {
	if (rect.height <= 0 || rect.width <= 0 || rect.top <= 0) return null;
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
 * Every source's lift, keyed by its registration. The token is the HIGHEST of them: the sources are all things at the
 * bottom of the window (the strip stack, a floating New slide door, the Playground's walk bar), so clearing the tallest
 * clears all.
 * One token (`--studio-toast-lift`) and one place that writes it, so no caller adds a number of its own.
 */
const lifts = new Map<object, number>();
function publish(): void {
	const root = document.documentElement;
	let top = 0;
	for (const v of lifts.values()) top = Math.max(top, v);
	if (top > 0) root.style.setProperty(TOAST_LIFT_VAR, `${top}px`);
	else root.style.removeProperty(TOAST_LIFT_VAR);
}
function setLift(key: object, lift: number | null): void {
	if (lift == null) lifts.delete(key);
	else lifts.set(key, lift);
	publish();
}

/**
 * Publish the lift for `el` and what floats out of it, and keep it current. Returns the stop.
 * `strip` is what a covering sheet marks (it hides the row, not the stack), so coverage is read from it.
 * A floating control registers itself the same way (NewSlideButton's `fab`): on a phone's edit pane the door floats
 * 16 px over the bottom with no strip under it, and a bottom toast spans the width.
 */
export function liftToastsOver(el: HTMLElement, strip: HTMLElement = el, { when }: { when?: string } = {}): () => void {
	const key = {};
	const apply = () => {
		// `when`: a media query the lift holds under, for a source a toast meets only at some widths (the Playground's
		// walk bar keeps its buttons at the left, clear of a bottom-right toast, and spans a phone's bottom).
		const off = when != null && !window.matchMedia?.(when).matches;
		const covered = off || strip.closest('[aria-hidden="true"], [inert]') != null;
		setLift(key, covered ? null : toastLift(reach(el), window.innerHeight));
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
		setLift(key, null);
	};
}
