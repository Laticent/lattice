// Fit: the arithmetic of object-fit and object-position, the crop report, and the steer that keeps
// every callout in view. A seeded property checks steer against place: whenever steer says it holds
// every spot, the placement it chose shows each of them whole. CARTIGLIO_SEED replays a run.
import { describe, expect, it } from 'vitest';
import { readFor, type Spot } from './address.js';
import { place, steer, toBox, visibility } from './fit.js';

const at = (s: string): Spot => {
	const r = readFor(s);
	if (!r.ok) throw new Error(r.detail);
	return r.spot;
};

describe('place', () => {
	it('covers a wide picture in a square box by cropping its sides, centered', () => {
		const p = place({ w: 2000, h: 1000 }, { x: 0, y: 0, w: 500, h: 500 }, { mode: 'cover' });
		expect(p.drawn).toEqual({ x: -250, y: 0, w: 1000, h: 500 });
		expect(p.visible).toEqual({ kind: 'region', x0: 0.25, y0: 0, x1: 0.75, y1: 1 });
	});

	it('honors object-position: focus 0 shows the left edge', () => {
		const p = place({ w: 2000, h: 1000 }, { x: 10, y: 20, w: 500, h: 500 }, { mode: 'cover', focusX: 0 });
		expect(p.drawn.x).toBe(10);
		expect(p.visible.x0).toBe(0);
		expect(p.visible.x1).toBe(0.5);
	});

	it('contains a picture whole, letterboxed', () => {
		const p = place({ w: 2000, h: 1000 }, { x: 0, y: 0, w: 500, h: 500 }, { mode: 'contain' });
		expect(p.drawn).toEqual({ x: 0, y: 125, w: 500, h: 250 });
		expect(p.visible).toEqual({ kind: 'region', x0: 0, y0: 0, x1: 1, y1: 1 });
		expect(toBox(p, 0.5, 0.5)).toEqual([250, 250]);
	});
});

describe('visibility', () => {
	const p = place({ w: 2000, h: 1000 }, { x: 0, y: 0, w: 500, h: 500 }, { mode: 'cover' });
	it('hides a cell the crop cut away, and keeps one in the middle', () => {
		expect(visibility(p, at('A4'))).toBe('hidden');
		expect(visibility(p, at('D4'))).toBe('whole');
	});
	it('calls a span the crop cuts partial, and one it misses hidden', () => {
		expect(visibility(p, at('B2-D3'))).toBe('partial');
		expect(visibility(p, at('A1-B8'))).toBe('hidden');
		expect(visibility(p, at('D1-E8'))).toBe('whole');
	});
	it('calls a point on the crop edge partial: its ring would be cut', () => {
		expect(visibility(p, { kind: 'point', x: 0.255, y: 0.5 })).toBe('partial');
	});
});

describe('steer', () => {
	const natural = { w: 2000, h: 1000 };
	const box = { w: 500, h: 500 };

	it('leaves a centered picture alone when the callouts are already in view', () => {
		expect(steer(natural, box, [at('D4')])).toEqual({ focusX: 0.5, focusY: 0.5, holdsAll: true });
	});

	it('shifts the crop toward a callout near the edge, just enough', () => {
		const s = steer(natural, box, [at('A4')]);
		expect(s.holdsAll).toBe(true);
		const p = place(natural, { x: 0, y: 0, ...box }, { mode: 'cover', focusX: s.focusX, focusY: s.focusY });
		expect(visibility(p, at('A4'))).toBe('whole');
		expect(s.focusX).toBeGreaterThan(0);
		expect(s.focusX).toBeLessThan(0.5);
	});

	it('says when the callouts span more than any crop can show', () => {
		expect(steer(natural, box, [at('A4'), at('H4')]).holdsAll).toBe(false);
	});

	it('keeps the preferred focus when it already holds every callout', () => {
		const s = steer(natural, box, [at('B4')], { x: 0 });
		expect(s.focusX).toBe(0);
	});

	it('holds every spot whenever it says it does (seeded)', () => {
		let seed = Number(process.env.CARTIGLIO_SEED || 20261209) >>> 0;
		const rnd = () => {
			seed = (seed + 0x6d2b79f5) >>> 0;
			let t = seed;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
		for (let i = 0; i < 2000; i++) {
			const nat = { w: 200 + rnd() * 3000, h: 200 + rnd() * 3000 };
			const bx = { x: 0, y: 0, w: 100 + rnd() * 1500, h: 100 + rnd() * 1500 };
			const spots: Spot[] = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ kind: 'point', x: rnd(), y: rnd() }));
			const s = steer(nat, bx, spots, { x: rnd(), y: rnd() });
			const p = place(nat, bx, { mode: 'cover', focusX: s.focusX, focusY: s.focusY });
			if (s.holdsAll) for (const sp of spots) expect(visibility(p, sp), JSON.stringify({ nat, bx, sp, s })).not.toBe('hidden');
		}
	});
});
