import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapInSlices } from './in-slices';

afterEach(() => vi.restoreAllMocks());

/** A clock the work itself moves, so the slicing is decided by the code and never by the machine. */
function fakeClock() {
	let t = 0;
	vi.spyOn(performance, 'now').mockImplementation(() => t);
	return (ms: number) => { t += ms; };
}

describe('mapInSlices', () => {
	it('gives every result in order', async () => {
		expect(await mapInSlices([1, 2, 3], (n, i) => n * 10 + i)).toEqual([10, 21, 32]);
		expect(await mapInSlices([], () => 1)).toEqual([]);
	});

	it('lets the page run between slices of long work', async () => {
		const spend = fakeClock();
		const log: string[] = [];
		const done = mapInSlices([1, 2, 3, 4], (n) => { log.push(`item ${n}`); spend(5); });
		log.push('page');
		await done;
		expect(log).toEqual(['item 1', 'item 2', 'page', 'item 3', 'item 4']);
	});

	it('stops once cancelled', async () => {
		const spend = fakeClock();
		let cancelled = false;
		const done = mapInSlices([1, 2, 3], (n) => { spend(9); return n; }, () => cancelled);
		cancelled = true;
		expect(await done).toEqual([1]);
	});
});
