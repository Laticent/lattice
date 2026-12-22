/**
 * The sync engine's test clock and settle (HARD RULE #32), shared by `engine.test.ts` and `engine.merge.test.ts`: a
 * clock that moves only when the test says, and a wait on every registered engine's `busy()` signal, not a count.
 */
import type { DeckVault } from '../../components/studio/deck-vault';
import type { Clock, SyncEngine } from './engine';

type Timer = { at: number; fn: () => void; seq: number };

/** A clock that moves only when the test says. `advance` fires due timers in order and lets each cycle settle. */
export function manualClock(start = Date.UTC(2026, 0, 1)) {
	let t = start;
	let seq = 0;
	const timers: Timer[] = [];
	const clock: Clock & { advance(ms: number): Promise<void>; pending(): number } = {
		now: () => t,
		setTimeout(fn, ms) {
			const h = { at: t + Math.max(0, ms), fn, seq: seq++ };
			timers.push(h);
			return h;
		},
		clearTimeout(h) {
			const i = timers.indexOf(h as Timer);
			if (i >= 0) timers.splice(i, 1);
		},
		async advance(ms) {
			const end = t + ms;
			for (;;) {
				await settle();
				timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
				const next = timers[0];
				if (!next || next.at > end) break;
				timers.shift();
				t = next.at;
				next.fn();
			}
			t = end;
			await settle();
		},
		pending: () => timers.length,
	};
	return clock;
}

/** Every engine in the test, so time moves only once each has finished its work or waits on the clock. */
export const engines = new Set<SyncEngine>();
/** Every deck engine, whose promotion timers run on the same clock. */
export const deckEngines = new Set<DeckVault>();

/** Wait on a signal, not a count (HARD RULE #32): until no engine is working (`busy()`: a cycle running and not asleep
 *  on the clock). Crypto and IndexedDB-shaped awaits finish on real time, so a fixed number of ticks loses the race
 *  under load (the checker's finding 2). */
export async function settle() {
	const tick = () => new Promise<void>((r) => setImmediate(r));
	await tick();
	for (let i = 0; i < 100_000 && ([...engines].some((e) => e.busy()) || [...deckEngines].some((d) => d.busy())); i++) await tick();
	await tick();
}

export type ManualClock = ReturnType<typeof manualClock>;

/** A storage action on each device, then time moves (backoff sleeps on the clock) until every cycle has finished. */
export async function run(clock: ManualClock, ...devs: { engine: SyncEngine }[]) {
	let done = false;
	const all = Promise.all(devs.map((d) => d.engine.syncNow().then(() => d.engine.idle()))).finally(() => {
		done = true;
	});
	for (let i = 0; i < 600 && !done; i++) await clock.advance(i === 0 ? 0 : 1_000);
	await all;
	// A cycle a timer started while the clock moved (a poll, a promotion's write) finishes too, so a test reads a settled
	// status. It may sleep on the clock (a backoff), so time moves while one runs.
	const working = () => devs.some((d) => (d.engine as unknown as { running: unknown }).running !== null);
	for (let i = 0; i < 600 && working(); i++) await clock.advance(i === 0 ? 0 : 1_000);
}
