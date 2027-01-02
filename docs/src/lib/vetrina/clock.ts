// Vetrina — the run's CLOCK: time that can stop.
//
// A walkthrough is made of waits and frame loops, each holding the run's AbortSignal. Pausing has to stop all of
// them at once and lose nothing: a wait keeps the time it had left, a glide goes on from where it was. So the
// clock travels WITH the signal. `run()` binds one; everything that already takes a signal finds it there, and a
// signal nobody bound (a bare `createStage()` host) reads plain time and behaves as it always did.

export interface RunClock {
	readonly paused: boolean;
	/** `performance.now()` less all time spent paused. */
	now(): number;
	/** A frame's own timestamp on this clock. */
	at(t: number): number;
	pause(): void;
	resume(): void;
	/** Called on each change; returns the unsubscribe. */
	watch(fn: (paused: boolean) => void): () => void;
	/** Milliseconds of narration said again after pauses. An action timed to a word waits this much longer. */
	rewound: number;
}

const clocks = new WeakMap<AbortSignal, RunClock>();

export function createClock(): RunClock {
	let lost = 0;
	let since: number | null = null;
	const watchers = new Set<(paused: boolean) => void>();
	const at = (t: number) => (since == null ? t : Math.min(t, since)) - lost;
	return {
		get paused() {
			return since != null;
		},
		now: () => at(performance.now()),
		at,
		pause() {
			if (since != null) return;
			since = performance.now();
			for (const fn of [...watchers]) fn(true);
		},
		resume() {
			if (since == null) return;
			lost += performance.now() - since;
			since = null;
			for (const fn of [...watchers]) fn(false);
		},
		watch(fn) {
			watchers.add(fn);
			return () => void watchers.delete(fn);
		},
		rewound: 0,
	};
}

export const bindClock = (signal: AbortSignal, clock: RunClock): void => void clocks.set(signal, clock);
export const clockOf = (signal?: AbortSignal): RunClock | undefined => (signal ? clocks.get(signal) : undefined);
/** Now, on the signal's clock (plain `performance.now()` when it has none). */
export const clockNow = (signal?: AbortSignal): number => clockOf(signal)?.now() ?? performance.now();

/** Run `fn` on the next animation frame that is not paused, with the frame's time on the signal's clock. */
export function onFrame(signal: AbortSignal | undefined, fn: (now: number) => void): void {
	const clock = clockOf(signal);
	requestAnimationFrame((t) => {
		if (!clock?.paused || signal?.aborted) return fn(clock ? clock.at(t) : t);
		const done = () => {
			off();
			signal?.removeEventListener('abort', done);
			onFrame(signal, fn);
		};
		const off = clock.watch(done);
		// An abort is the other way out of a pause; the loop looks at its own signal and ends.
		signal?.addEventListener('abort', done, { once: true });
	});
}
