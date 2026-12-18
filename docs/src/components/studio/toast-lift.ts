/**
 * Keep the Studio's toasts off the slide strip (#3782 A5), the floating New slide door and the phone's keyboard.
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
 * Playground's walk bar). Desktop and tablet stand 24 px above it; a phone 16 px above it, or above the home indicator
 * when nothing lifts it (a lift already clears the indicator).
 */
export const LIFTED_OFFSET = { bottom: `calc(24px + var(${TOAST_LIFT_VAR}, 0px))` };
export const LIFTED_MOBILE_OFFSET = { bottom: `calc(16px + max(env(safe-area-inset-bottom, 0px), var(${TOAST_LIFT_VAR}, 0px)))` };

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
 * Every source's lift, keyed by its registration. The token is the HIGHEST of them: the sources are all things at the
 * bottom of the window (the strip stack, a floating New slide door, the keyboard), so clearing the tallest clears all.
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

/**
 * How much of the window's bottom a software keyboard covers, from the visual viewport; null when none does. A pinch
 * zoom also shrinks the visual viewport, so only an unzoomed one counts.
 */
export function keyboardLift(innerHeight: number, vv: { height: number; offsetTop: number; scale: number }): number | null {
	if (Math.abs(vv.scale - 1) > 0.01) return null;
	const covered = Math.round(innerHeight - vv.height - vv.offsetTop);
	return covered > 0 ? covered : null;
}

/**
 * Lift toasts over the software keyboard while it is up. iOS keeps a `position: fixed; bottom` box at the bottom of
 * the LAYOUT viewport, behind the keyboard, so a bottom toast raised while typing was never seen. The keyboard's
 * height comes from `visualViewport`, as `use-visual-viewport.ts` reads it. Returns the stop.
 * UNVERIFIED (#23): the inset during the keyboard's own animation is confirmed only on a real iPhone.
 */
export function liftToastsOverKeyboard(): () => void {
	const vv = typeof window === 'undefined' ? null : window.visualViewport;
	if (!vv) return () => {};
	const key = {};
	let raf = 0;
	const measure = () => {
		raf = 0;
		setLift(key, keyboardLift(window.innerHeight, vv));
	};
	const onGeom = () => {
		if (!raf) raf = requestAnimationFrame(measure);
	};
	vv.addEventListener('resize', onGeom);
	vv.addEventListener('scroll', onGeom);
	measure();
	return () => {
		if (raf) cancelAnimationFrame(raf);
		vv.removeEventListener('resize', onGeom);
		vv.removeEventListener('scroll', onGeom);
		setLift(key, null);
	};
}
