/**
 * `work`, or the error `fail` makes when nothing moved for `seconds`. For a browser call that can go silent and never
 * settle (a decode, a canvas write, a lock another tab holds), where waiting forever would leave a person in front of a spinner.
 *
 * Work of several steps is given as a function and calls `moved` after each: the count starts again, so slow work that is
 * still moving is never cut short. The seconds are counted one by one while the page runs, never read from the clock: a
 * laptop that slept or a tab the browser paused is not called silent when it wakes.
 */
export function answerWithin<T>(work: Promise<T> | ((moved: () => void) => Promise<T>), seconds: number, fail: () => Error): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let left = seconds;
		const clock = setInterval(() => {
			left--;
			if (left > 0) return;
			clearInterval(clock);
			reject(fail());
		}, 1000);
		const running = typeof work === 'function' ? work(() => (left = seconds)) : work;
		running.then(resolve, reject).finally(() => clearInterval(clock));
	});
}
