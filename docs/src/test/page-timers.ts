import { afterEach, beforeEach } from 'vitest';

/** End each page's timers with its test; call it once, above the file's own hooks. One that fires later runs a page that knows no
 *  page of the next test: it takes a live one for closed, and its unsaved notes with it. Pages that share a storage in a browser
 *  share their locks as well. Returns what stops them now, for a test that runs many pages in turn. */
export function endPageTimers(): () => void {
	const timers = new Set<ReturnType<typeof setTimeout>>();
	const stop = () => {
		for (const t of timers) clearTimeout(t);
		timers.clear();
	};
	const real = globalThis.setTimeout;
	beforeEach(() => {
		globalThis.setTimeout = ((...a: Parameters<typeof setTimeout>) => {
			const t = real(...a);
			timers.add(t);
			return t;
		}) as typeof setTimeout;
	});
	afterEach(() => {
		globalThis.setTimeout = real;
		stop();
	});
	return stop;
}
