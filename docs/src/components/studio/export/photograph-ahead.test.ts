import { describe, expect, it } from 'vitest';
import { PICTURES, photographAhead, picturesHeld } from './photograph-ahead.js';

// A deck of `total` slides whose pictures are written only when the test says so. `log` is what happened, in order.
function deck(total: number, held: number, place: (i: number, picture: string) => unknown = () => {}) {
	const log: string[] = [];
	const writes: { finish: () => void; fail: (e: Error) => void }[] = [];
	let alive = 0;
	let most = 0;
	const run = photographAhead<string>(total, {
		held,
		shoot: async (i) => {
			log.push(`shoot ${i}`);
			most = Math.max(most, ++alive);
			const encoded = new Promise<string>((resolve, reject) => {
				writes[i] = { finish: () => resolve(`picture ${i}`), fail: reject };
			});
			encoded.catch(() => {});
			return { encoded };
		},
		place: async (i, picture) => {
			log.push(`place ${i}`);
			alive--;
			await place(i, picture);
		},
	});
	run.catch(() => {});
	return { log, writes, run, most: () => most };
}
// Turns of the event loop until the loop has nothing left to do but wait on a write.
const settle = async () => {
	for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r));
};

describe('photographAhead', () => {
	it('photographs the next slide while a picture is still being written, and no further than `held`', async () => {
		const two = deck(5, 2);
		await settle();
		expect(two.log, 'slide 2 is photographed before slide 1 is written; slide 3 waits').toEqual(['shoot 0', 'shoot 1']);
		two.writes[0].finish();
		await settle();
		expect(two.log).toEqual(['shoot 0', 'shoot 1', 'place 0', 'shoot 2']);
	});

	it('one slide at a time where one picture is all a device may hold', async () => {
		const one = deck(3, 1);
		await settle();
		expect(one.log).toEqual(['shoot 0']);
		for (let i = 0; i < 3; i++) {
			one.writes[i].finish();
			await settle();
		}
		await one.run;
		expect(one.log).toEqual(['shoot 0', 'place 0', 'shoot 1', 'place 1', 'shoot 2', 'place 2']);
		expect(one.most()).toBe(1);
	});

	it('one at a time includes placing it: the next slide waits until `place` is done', async () => {
		let placed = () => {};
		const one = deck(2, 1, () => new Promise<void>((r) => { placed = r; }));
		await settle();
		one.writes[0].finish();
		await settle();
		expect(one.log).toEqual(['shoot 0', 'place 0']);
		placed();
		await settle();
		expect(one.log).toEqual(['shoot 0', 'place 0', 'shoot 1']);
	});

	it('places each slide\'s own picture, in slide order, however the writes finish', async () => {
		const placed: string[] = [];
		const d = deck(4, 3, (i, picture) => placed.push(`${i}: ${picture}`));
		await settle();
		for (const i of [2, 1, 0]) d.writes[i].finish();
		await settle();
		d.writes[3].finish();
		await d.run;
		expect(placed).toEqual(['0: picture 0', '1: picture 1', '2: picture 2', '3: picture 3']);
		expect(d.most()).toBe(3);
	});

	it('a picture that cannot be written stops the export: nothing after it is photographed or placed', async () => {
		const d = deck(5, 2);
		await settle();
		d.writes[0].fail(new Error('no memory'));
		await expect(d.run).rejects.toThrow('no memory');
		await settle();
		expect(d.log).toEqual(['shoot 0', 'shoot 1']);
	});

	it('holds three pictures on FULL, and one on LITE or where the browser does not report its memory', () => {
		expect(picturesHeld(false, true)).toBe(3);
		expect(picturesHeld(true, true)).toBe(1);
		expect(picturesHeld(false, false), 'Safari and Firefox').toBe(1);
		expect(PICTURES, 'printing, in every browser').toBe(3);
	});
});
