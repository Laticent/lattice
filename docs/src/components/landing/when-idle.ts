/** Run `fn` when the browser is next idle (a short timeout where it has no idle callback). */
export function whenIdle(fn: () => void, timeout = 2000): () => void {
	const w = window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
	if (w.requestIdleCallback) {
		const h = w.requestIdleCallback(fn, { timeout });
		return () => w.cancelIdleCallback?.(h);
	}
	const t = window.setTimeout(fn, 300);
	return () => window.clearTimeout(t);
}
