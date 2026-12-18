// Ink and snap read pixels, so they are tested on synthetic pictures whose answer is known: a dark
// sky with a pale moon, a pale wall with a dark figure.
import { describe, expect, it } from 'vitest';
import { contrast, type Luma, lumaOf, pickInk, sampler } from './ink.js';
import { snap } from './snap.js';

/** A w×h grayscale picture, `bg` everywhere and `fg` inside the rectangle [x0,x1)×[y0,y1) (pixels). */
function picture(w: number, h: number, bg: number, fg?: { v: number; x0: number; y0: number; x1: number; y1: number }): Luma {
	const data = new Float32Array(w * h).fill(bg);
	if (fg) for (let y = fg.y0; y < fg.y1; y++) for (let x = fg.x0; x < fg.x1; x++) data[y * w + x] = fg.v;
	return { w, h, data };
}

describe('lumaOf', () => {
	it('reads sRGB to relative luminance, and alpha over white', () => {
		const rgba = new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 128, 128, 128, 255]);
		const l = lumaOf(rgba, 4, 1);
		expect(l.data[0]).toBeCloseTo(0, 5);
		expect(l.data[1]).toBeCloseTo(1, 5);
		expect(l.data[2]).toBeCloseTo(1, 5);
		expect(l.data[3]).toBeCloseTo(0.2158, 3);
	});
});

describe('sampler', () => {
	it('averages any rectangle in four reads, clamped to the picture', () => {
		const s = sampler(picture(100, 100, 0.2, { v: 0.8, x0: 50, y0: 0, x1: 100, y1: 100 }));
		expect(s(0, 0, 1, 1)).toBeCloseTo(0.5, 6);
		expect(s(0, 0, 0.5, 1)).toBeCloseTo(0.2, 6);
		expect(s(0.5, 0, 1, 1)).toBeCloseTo(0.8, 6);
		expect(s(-1, -1, 0.25, 2)).toBeCloseTo(0.2, 6);
		expect(s(0.999, 0.5, 0.999, 0.5)).toBeCloseTo(0.8, 6);
	});
});

describe('pickInk', () => {
	const night = sampler(picture(200, 100, 0.03, { v: 0.85, x0: 140, y0: 20, x1: 180, y1: 60 }));
	it('draws light ink on a dark sky and dark ink on a pale moon', () => {
		expect(pickInk(night, { kind: 'point', x: 0.2, y: 0.5 })).toBe('light');
		expect(pickInk(night, { kind: 'point', x: 0.8, y: 0.4 })).toBe('dark');
	});
	it('reads a region by its edge, where the ring is drawn, not its middle', () => {
		// A pale moon inside a dark frame: the ring sits on the dark, so light ink.
		expect(pickInk(night, { kind: 'region', x0: 0.6, y0: 0.05, x1: 1, y1: 0.75 })).toBe('light');
	});
	it('agrees with the contrast it claims', () => {
		expect(contrast(1, 0)).toBeCloseTo(21, 6);
		expect(contrast(0.2, 0.2)).toBe(1);
	});
});

describe('snap', () => {
	const wall = picture(400, 400, 0.85, { v: 0.05, x0: 160, y0: 120, x1: 240, y1: 320 });
	const region = { kind: 'region' as const, x0: 0.25, y0: 0.25, x1: 0.75, y1: 0.9 };

	it('fits the ring to the figure, padded, and never past the region', () => {
		const r = snap(wall, region);
		expect(r.snapped).toBe(true);
		expect(r.region.x0).toBeGreaterThanOrEqual(region.x0);
		expect(r.region.x1).toBeLessThanOrEqual(region.x1);
		expect(r.region.y0).toBeGreaterThanOrEqual(region.y0);
		expect(r.region.y1).toBeLessThanOrEqual(region.y1);
		expect(r.region.x0).toBeCloseTo(0.4 - 0.02, 2);
		expect(r.region.x1).toBeCloseTo(0.6 + 0.02, 2);
		expect(r.region.y0).toBeCloseTo(0.3 - 0.026, 2);
		expect(r.region.y1).toBeCloseTo(0.8 + 0.026, 2);
	});

	it('keeps the rectangle when nothing stands apart', () => {
		const r = snap(picture(400, 400, 0.5), region);
		expect(r).toEqual({ snapped: false, region, reason: 'no-subject' });
	});

	it('keeps the rectangle when the subject already fills it', () => {
		const r = snap(wall, { kind: 'region', x0: 0.41, y0: 0.31, x1: 0.59, y1: 0.79 });
		expect(r.snapped).toBe(false);
	});

	it('refuses a region too small to read', () => {
		const r = snap(picture(40, 40, 0.5), { kind: 'region', x0: 0, y0: 0, x1: 0.1, y1: 0.1 });
		expect(r.snapped || r.reason).toBe('too-small');
	});
});
