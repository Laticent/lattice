/** No letter for this long, on a page that keeps up, and the typing is over. */
const QUIET_MS = 400;
/** A letter or a tick later than this means the page fell behind. */
const LATE_MS = 150;
const TICK_MS = 50;
/** This many ticks in a row must agree. After a standstill the first tick can run before the letters that waited behind it. */
const TICKS = 4;

/**
 * Calls `then` once, when no typed letter can still be on its way to the page: none came for `QUIET_MS` and nothing is
 * late. On a page that stays slow it waits four times as long instead. Returns a function that ends the wait.
 */
export function whenTypingSettles(then: () => void): () => void {
	let last = performance.now();
	let tick = last;
	let lateKey = false;
	let onTime = 0;
	let quiet = 0;
	const key = (e: Event) => {
		lateKey = performance.now() - e.timeStamp > LATE_MS;
		last = performance.now();
		quiet = 0;
		// Again once the letter is in: on a slow page that work takes a while, and it is not quiet time.
		setTimeout(() => {
			last = performance.now();
		}, 0);
	};
	const timer = setInterval(() => {
		const now = performance.now();
		onTime = now - tick > LATE_MS ? 0 : onTime + 1;
		quiet = now - last > QUIET_MS * 4 ? quiet + 1 : 0;
		tick = now;
		if (quiet < TICKS && (lateKey || onTime < TICKS || now - last <= QUIET_MS)) return;
		stop();
		then();
	}, TICK_MS);
	const types = ['keydown', 'beforeinput'];
	const stop = () => {
		clearInterval(timer);
		for (const type of types) window.removeEventListener(type, key, true);
	};
	for (const type of types) window.addEventListener(type, key, true);
	return stop;
}
