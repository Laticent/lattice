// Layout: the three styles, the composition's pick, every fallback and its reason, and the
// invariants a reader relies on: labels never overlap, a chip stays on the picture and off the text
// card, a leader's run over the picture stays under a quarter of its width.
import { describe, expect, it } from 'vitest';
import { readFor, type Spot } from './address.js';
import { place, type Rect } from './fit.js';
import { type CalloutInput, type Lane, layout, MAX_LEADER_RUN, pickStyle } from './layout.js';
import { overlaySvg } from './svg.js';

const at = (s: string): Spot => {
	const r = readFor(s);
	if (!r.ok) throw new Error(r.detail);
	return r.spot;
};
const callout = (id: string, n: number, where: string | Spot, w = 220, h = 44): CalloutInput => ({
	id,
	n,
	spot: typeof where === 'string' ? at(where) : where,
	ink: 'light',
	label: { w, h },
});
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// A gallery slide: the picture in the middle, a lane on each side.
const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
const lanes: Lane[] = [
	{ side: 'left', x: 40, y: 200, w: 340, h: 550 },
	{ side: 'right', x: 1300, y: 200, w: 280, h: 550 },
];

describe('pickStyle', () => {
	it('gives a margin leaders, a full-bleed picture chips, a crowd pins', () => {
		expect(pickStyle('gallery', 3, true)).toBe('leader');
		expect(pickStyle('clean', 2, false)).toBe('pin');
		expect(pickStyle('full-bleed', 2, false)).toBe('chip');
		expect(pickStyle('statement', 1, true)).toBe('chip');
		expect(pickStyle('split', 6, true)).toBe('pin');
	});
});

describe('leader', () => {
	const out = layout({
		placement: gallery,
		composition: 'gallery',
		lanes,
		callouts: [callout('a', 1, 'A1'), callout('b', 2, 'H1'), callout('c', 3, 'F3-H6')],
	});

	it('sends each label to the lane on its own side', () => {
		expect(out.style).toBe('leader');
		expect(out.fallback).toBeNull();
		const side = (id: string) => (out.labels.find((l) => l.id === id) as Rect).x < 640;
		expect(side('a')).toBe(true);
		expect(side('b')).toBe(false);
		expect(side('c')).toBe(false);
	});

	it('keeps labels apart and inside their lane', () => {
		for (const a of out.labels) {
			const lane = lanes.find((l) => a.x >= l.x && a.x + a.w <= l.x + l.w) as Lane;
			expect(lane, a.id).toBeTruthy();
			expect(a.y).toBeGreaterThanOrEqual(lane.y);
			expect(a.y + a.h).toBeLessThanOrEqual(lane.y + lane.h);
			for (const b of out.labels) if (a !== b) expect(overlap(a, b), `${a.id}/${b.id}`).toBe(false);
		}
	});

	it('ends every leader at its label, and runs under a quarter of the picture', () => {
		for (const l of out.leaders) {
			const label = out.labels.find((x) => x.id === l.id) as Rect;
			const end = l.offPicture[l.offPicture.length - 1];
			expect(end[1]).toBeCloseTo(label.y + label.h / 2, 5);
			if (l.onPicture.length) expect(Math.abs(l.onPicture[1][0] - l.onPicture[0][0])).toBeLessThanOrEqual(MAX_LEADER_RUN * 880);
		}
	});

	it('falls back to pins when a leader would cross the picture', () => {
		const far = layout({ placement: gallery, composition: 'gallery', lanes: [lanes[1]], callouts: [callout('a', 1, 'A4')] });
		expect(far.style).toBe('pin');
		expect(far.fallback).toEqual({ from: 'leader', reason: 'long-leader' });
		expect(far.badges).toHaveLength(1);
		expect(far.key).toEqual(['a']);
	});

	it('falls back to pins when a lane cannot hold its labels', () => {
		const tall = layout({
			placement: gallery,
			composition: 'gallery',
			lanes,
			callouts: ['H1', 'H3', 'H5', 'H7'].map((c, i) => callout(c, i + 1, c, 200, 160)),
		});
		expect(tall.fallback).toEqual({ from: 'leader', reason: 'no-room' });
	});

	it('falls back to pins with no lane at all, and past five callouts', () => {
		const none = layout({ placement: gallery, composition: 'gallery', style: 'leader', callouts: [callout('a', 1, 'D4')] });
		expect(none.fallback).toEqual({ from: 'leader', reason: 'no-lane' });
		const many = layout({
			placement: gallery,
			composition: 'gallery',
			style: 'chip',
			lanes,
			callouts: ['A1', 'B2', 'C3', 'D4', 'E5', 'F6'].map((c, i) => callout(c, i + 1, c)),
		});
		expect(many.fallback).toEqual({ from: 'chip', reason: 'crowded' });
	});
});

describe('chip', () => {
	const bleed = place({ w: 3200, h: 2000 }, { x: 0, y: 0, w: 1600, h: 900 }, { mode: 'cover' });
	const card = { x: 64, y: 659, w: 588, h: 177 };

	it('sets chips on the picture, clear of the text card, each other and the marks', () => {
		const out = layout({
			placement: bleed,
			composition: 'full-bleed',
			obstacles: [card],
			callouts: [callout('a', 1, { kind: 'point', x: 0.22, y: 0.4 }, 300, 44), callout('b', 2, 'G3', 220, 44)],
		});
		expect(out.style).toBe('chip');
		expect(out.chips).toHaveLength(2);
		for (const c of out.chips) {
			expect(overlap(c, card)).toBe(false);
			expect(c.x).toBeGreaterThanOrEqual(0);
			expect(c.x + c.w).toBeLessThanOrEqual(1600);
		}
		expect(overlap(out.chips[0], out.chips[1])).toBe(false);
	});

	it('falls back to pins when no spot around a mark is clear', () => {
		const out = layout({
			placement: bleed,
			composition: 'full-bleed',
			obstacles: [{ x: 0, y: 0, w: 1600, h: 900 }],
			callouts: [callout('a', 1, 'D4')],
		});
		expect(out.fallback).toEqual({ from: 'chip', reason: 'no-room' });
	});
});

describe('crop', () => {
	it('drops a callout the crop hides, and reports one it cuts', () => {
		const square = place({ w: 2000, h: 1000 }, { x: 0, y: 0, w: 500, h: 500 }, { mode: 'cover' });
		const out = layout({ placement: square, composition: 'clean', callouts: [callout('gone', 1, 'A4'), callout('cut', 2, 'B2-D3'), callout('kept', 3, 'D4')] });
		expect(out.dropped).toEqual([{ id: 'gone', reason: 'cropped' }]);
		expect(out.clipped).toEqual(['cut']);
		expect(out.marks.map((m) => m.id)).toEqual(['cut', 'kept']);
		const cut = out.marks[0];
		if (cut.shape !== 'box') throw new Error('a span is a box');
		expect(cut.x).toBeGreaterThanOrEqual(0);
	});
});

describe('spotlight and svg', () => {
	it('dims all but the spotlit region, and draws only classes, never colors', () => {
		const bleed = place({ w: 1440, h: 900 }, { x: 0, y: 0, w: 1600, h: 1000 }, { mode: 'cover' });
		const out = layout({
			placement: bleed,
			composition: 'full-bleed',
			callouts: [{ ...callout('p', 1, 'E3-H6'), spotlight: true }],
		});
		expect(out.spotlight?.shape).toBe('box');
		const svg = overlaySvg(out, { width: 1600, height: 1000, idPrefix: 's1' });
		expect(svg).toContain('mask="url(#s1-spot)"');
		expect(svg).toContain('class="cartiglio-dim"');
		expect(svg).not.toMatch(/#[0-9a-f]{3,8}\b(?!-)/i);
		expect(svg).not.toMatch(/stroke="|style="/);
		expect(svg).toContain('aria-hidden="true"');
	});

	it('numbers a pin badge with the callout number only', () => {
		const out = layout({ placement: gallery, composition: 'clean', callouts: [callout('a', 7, 'D4')] });
		expect(overlaySvg(out, { width: 1600, height: 900 })).toMatch(/>7<\/text>/);
	});
});
