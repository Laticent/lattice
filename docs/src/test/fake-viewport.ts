/**
 * jsdom ships no `visualViewport`. This installs one a test can move, for the tests of what reads the keyboard from it.
 *
 * Keyed by EVENT TYPE, not just by function. `useKeyboardInset` registers the same callback
 * for `resize` and `scroll`, so a plain Set of functions collapses them to one and cannot
 * tell "subscribed to both" from "subscribed to one" — and `scroll` is the event that fires
 * when iOS shifts the visible band without resizing it.
 */
export function fakeViewport(height: number) {
	const listeners = new Map<string, Set<() => void>>();
	const bucket = (type: string) => {
		let set = listeners.get(type);
		if (!set) listeners.set(type, (set = new Set()));
		return set;
	};
	const vv = {
		height,
		offsetTop: 0,
		addEventListener: (type: string, fn: () => void) => bucket(type).add(fn),
		removeEventListener: (type: string, fn: () => void) => bucket(type).delete(fn),
		/** Raise or dismiss the keyboard: the visual viewport shrinks, innerHeight doesn't. Every subscriber hears it,
		 *  whatever type it subscribed under — the browser fires resize and scroll together as the keyboard settles. */
		set(h: number) {
			vv.height = h;
			for (const set of listeners.values()) for (const fn of [...set]) fn();
		},
		get listenerCount() {
			let n = 0;
			for (const set of listeners.values()) n += set.size;
			return n;
		},
	};
	Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true, writable: true });
	return vv;
}
