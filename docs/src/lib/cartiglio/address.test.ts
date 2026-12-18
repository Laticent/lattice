// Address: every form the notation allows, every problem it names, and the house rules it follows
// (engineering/house-style.md § Notation): `-` is a range, percentages are bare numbers.
import { describe, expect, it } from 'vitest';
import { boundsOf, cellName, NAMED_POINTS, readAddress, readFor, readXY, type Spot } from './address.js';

const spot = (r: ReturnType<typeof readAddress>): Spot => {
	if (!r.ok) throw new Error(`expected a spot, got ${r.problem}: ${r.detail}`);
	return r.spot;
};

describe('readFor', () => {
	it('reads a cell at its center: A1 top-left, H8 bottom-right', () => {
		expect(spot(readFor('A1'))).toEqual({ kind: 'point', x: 1 / 16, y: 1 / 16 });
		expect(spot(readFor('H8'))).toEqual({ kind: 'point', x: 15 / 16, y: 15 / 16 });
		expect(spot(readFor('c3'))).toEqual({ kind: 'point', x: 5 / 16, y: 5 / 16 });
	});

	it('reads a span as the rectangle from the first cell through the last, in either order', () => {
		const r = { kind: 'region', x0: 2 / 8, y0: 2 / 8, x1: 5 / 8, y1: 4 / 8 };
		expect(spot(readFor('C3-E4'))).toEqual(r);
		expect(spot(readFor('E4-C3'))).toEqual(r);
		expect(spot(readFor('e4 - c3'))).toEqual(r);
		expect(spot(readFor('D5-D5'))).toEqual({ kind: 'region', x0: 3 / 8, y0: 4 / 8, x1: 4 / 8, y1: 5 / 8 });
	});

	it('reads the nine named points and their short forms, case-blind', () => {
		expect(NAMED_POINTS).toHaveLength(9);
		expect(spot(readFor('top-left'))).toEqual({ kind: 'point', x: 1 / 6, y: 1 / 6 });
		expect(spot(readFor('TL'))).toEqual(spot(readFor('top-left')));
		expect(spot(readFor('C'))).toEqual({ kind: 'point', x: 0.5, y: 0.5 });
		expect(spot(readFor('Bottom-Right'))).toEqual({ kind: 'point', x: 5 / 6, y: 5 / 6 });
		for (const [short, long] of [['TC', 'top'], ['TR', 'top-right'], ['L', 'left'], ['R', 'right'], ['BL', 'bottom-left'], ['BC', 'bottom'], ['BR', 'bottom-right']]) {
			expect(spot(readFor(short))).toEqual(spot(readFor(long)));
		}
	});

	it('refuses what is not a cell, a span or a named point, and says what is', () => {
		for (const bad of ['I1', 'A9', 'A0', 'C3:E4', 'C3-', 'middle', '62%/38%']) {
			const r = readFor(bad);
			expect(r.ok, bad).toBe(false);
			if (!r.ok) {
				expect(r.problem).toBe('unknown-spot');
				expect(r.detail).toMatch(/A1–H8/);
			}
		}
		const empty = readFor('  ');
		expect(empty.ok || empty.problem).toBe('empty');
	});
});

describe('readXY', () => {
	it('reads two bare percentages as a point, decimals included', () => {
		expect(spot(readXY('62', '38'))).toEqual({ kind: 'point', x: 0.62, y: 0.38 });
		expect(spot(readXY('5.5', '.5'))).toEqual({ kind: 'point', x: 0.055, y: 0.005 });
		expect(spot(readXY('0', '100'))).toEqual({ kind: 'point', x: 0, y: 1 });
	});

	it('reads two ranges as a region, in either order', () => {
		expect(spot(readXY('48-99', '28-74'))).toEqual({ kind: 'region', x0: 0.48, y0: 0.28, x1: 0.99, y1: 0.74 });
		expect(spot(readXY('99 - 48', '74-28'))).toEqual({ kind: 'region', x0: 0.48, y0: 0.28, x1: 0.99, y1: 0.74 });
	});

	it('names each problem', () => {
		const problem = (x: string, y: string) => {
			const r = readXY(x, y);
			return r.ok ? 'ok' : r.problem;
		};
		expect(problem('40', '10-20')).toBe('mixed-axes');
		expect(problem('120', '4')).toBe('out-of-picture');
		expect(problem('30-30', '10-20')).toBe('out-of-picture');
		expect(problem('62%', '38')).toBe('not-a-number');
		expect(problem('-5', '3')).toBe('not-a-number');
		expect(problem('abc', '3')).toBe('not-a-number');
	});
});

describe('readAddress', () => {
	it('takes for= or the x=/y= pair, never both', () => {
		expect(spot(readAddress({ for: 'B2' }))).toEqual(spot(readFor('B2')));
		expect(spot(readAddress({ x: '10', y: '20' }))).toEqual({ kind: 'point', x: 0.1, y: 0.2 });
		const both = readAddress({ for: 'B2', x: '1', y: '2' });
		expect(both.ok || both.problem).toBe('two-addresses');
		const half = readAddress({ x: '1' });
		expect(half.ok || half.problem).toBe('missing-axis');
		const none = readAddress({});
		expect(none.ok || none.problem).toBe('empty');
	});
});

describe('cellName and boundsOf', () => {
	it('names the cell that holds a point, the grid the author sees', () => {
		expect(cellName(0, 0)).toBe('A1');
		expect(cellName(0.999, 0.999)).toBe('H8');
		expect(cellName(1, 1)).toBe('H8');
		expect(cellName(5 / 16, 5 / 16)).toBe('C3');
		for (const name of ['A1', 'D4', 'G7', 'H2']) {
			const s = spot(readFor(name));
			if (s.kind !== 'point') throw new Error('a cell is a point');
			expect(cellName(s.x, s.y)).toBe(name);
		}
	});

	it('bounds points and regions together, and none as null', () => {
		expect(boundsOf([])).toBeNull();
		expect(boundsOf([spot(readFor('A1')), spot(readFor('C3-D4'))])).toEqual({ kind: 'region', x0: 1 / 16, y0: 1 / 16, x1: 0.5, y1: 0.5 });
	});
});
