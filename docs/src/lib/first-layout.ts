/**
 * Start something that reads layout, without forcing it for a pane nobody can see.
 *
 * A reader of `scrollTop` or a box forces the browser to lay out everything changed so far, inside the caller's own task.
 * For a pane on screen that is the price of being right before the next paint, so `start` runs at once. For a hidden one
 * (a phone builds Compose behind the preview, just after the Studio looks ready) it runs in a ResizeObserver's first call:
 * after the browser's own layout, before that frame paints. Observers are called in the order they were made, so two
 * callers keep their order. Where there is no ResizeObserver, `start` runs at once.
 *
 * The parent is watched too, because `start` may observe `el` itself. Inside a delivery the browser takes on only
 * elements deeper than the shallowest one delivered; anything else waits a frame and raises the window error
 * "ResizeObserver loop completed with undelivered notifications", which the crash report counts.
 *
 * `start` returns its own stop; so does this, before or after it has run.
 */
export function afterFirstLayout(el: Element, onScreen: boolean, start: () => () => void): () => void {
	if (onScreen || typeof ResizeObserver === 'undefined') return start();
	let stop: (() => void) | null = null;
	const ro = new ResizeObserver(() => {
		ro.disconnect();
		stop ??= start();
	});
	if (el.parentElement) ro.observe(el.parentElement);
	ro.observe(el);
	return () => {
		ro.disconnect();
		stop?.();
	};
}
