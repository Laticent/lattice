// Layout: the three styles, the composition's pick, every fallback and its reason, and the
// invariants a reader relies on: labels never overlap, a chip stays on the picture and off the text
// card, a leader's run over the picture stays under a quarter of its width.
import { describe, expect, it } from 'vitest';
import { graphLayoutKernel } from '../trama/index.js';
import { readFor, type Spot } from './address.js';
import { place, type Rect } from './fit.js';
import { TEXTURE_MAX, textureOf } from './ink.js';
import {
	busyness,
	type CalloutInput,
	crosses,
	edgeNearest,
	FLAT,
	type Label,
	type Lane,
	type LayoutInput,
	layout as layoutOf,
	MARK_STYLES,
	MAX_LEADER_RUN,
	type Mark,
	markBounds,
	type Pt,
	pickStyle,
} from './layout.js';
import { overlaySvg } from './svg.js';

// Leaders the templates tangle are routed by Trama's fixed-positions router, as the page's placer routes them.
const router = graphLayoutKernel();
const layout = (input: LayoutInput) => layoutOf({ router, ...input });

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
		expect(out.spotlights[0]?.shape).toBe('box');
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

describe('marks and their lines', () => {
	const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
	/** Whether `p` lies on the mark's drawn edge. */
	const onEdge = (m: Mark, p: Pt): boolean => {
		switch (m.shape) {
			case 'ring':
				return near(((p[0] - m.cx) / m.rx) ** 2 + ((p[1] - m.cy) / m.ry) ** 2, 1);
			case 'dot':
				return near(Math.hypot(p[0] - m.cx, p[1] - m.cy), m.r);
			case 'underline':
				return near(p[1], m.y) && p[0] >= m.x0 - 0.01 && p[0] <= m.x1 + 0.01;
			default: {
				const inX = p[0] >= m.x - 0.01 && p[0] <= m.x + m.w + 0.01;
				const inY = p[1] >= m.y - 0.01 && p[1] <= m.y + m.h + 0.01;
				return (inY && (near(p[0], m.x) || near(p[0], m.x + m.w))) || (inX && (near(p[1], m.y) || near(p[1], m.y + m.h)));
			}
		}
	};
	const segments = (pts: readonly Pt[]) => pts.slice(1).map((p, i) => [pts[i], p] as const);
	// Spans and points near each side, so the left lane takes some and the right lane the rest.
	const spots: Spot[] = [
		{ kind: 'region', x0: 0.05, y0: 0.1, x1: 0.2, y1: 0.18 },
		{ kind: 'point', x: 0.12, y: 0.6 },
		{ kind: 'region', x0: 0.78, y0: 0.4, x1: 0.95, y1: 0.47 },
		{ kind: 'point', x: 0.88, y: 0.85 },
	];

	for (const mark of MARK_STYLES) {
		it(`ends every leader on a ${mark}'s edge, on the side facing the label, and never crosses what it names`, () => {
			const out = layout({
				placement: gallery,
				composition: 'gallery',
				lanes,
				callouts: spots.map((spot, i) => ({ ...callout(String(i), i + 1, spot, 200, 40), mark })),
			});
			expect(out.style).toBe('leader');
			expect(out.marks.every((m) => m.shape === mark)).toBe(true);
			for (const l of out.leaders) {
				const m = out.marks.find((x) => x.id === l.id) as Mark;
				const label = out.labels.find((x) => x.id === l.id) as Label;
				const run = l.onPicture.length ? l.onPicture : l.offPicture;
				expect(onEdge(m, run[0]), `${mark} ${l.id} starts at ${run[0]}`).toBe(true);
				// The side facing the label.
				const mid = m.target.x + m.target.w / 2;
				expect(Math.sign(run[0][0] - mid) || Math.sign(label.x - mid)).toBe(Math.sign(label.x - mid));
				// A dot marks the middle of what it names, so only a dot's line ends inside it.
				if (mark !== 'dot') for (const [a, b] of segments([...l.onPicture, ...l.offPicture])) expect(crosses(a, b, m.target), `${mark} ${l.id}`).toBe(false);
			}
		});

		it(`ties every chip to a ${mark}'s edge, and never across what it names`, () => {
			const bleed = place({ w: 3200, h: 2000 }, { x: 0, y: 0, w: 1600, h: 900 }, { mode: 'cover' });
			const out = layout({
				placement: bleed,
				composition: 'full-bleed',
				callouts: [
					{ ...callout('a', 1, { kind: 'region', x0: 0.3, y0: 0.3, x1: 0.45, y1: 0.4 }, 200, 40), mark },
					{ ...callout('b', 2, { kind: 'point', x: 0.7, y: 0.6 }, 200, 40), mark },
				],
			});
			expect(out.style).toBe('chip');
			for (const c of out.chips) {
				const m = out.marks.find((x) => x.id === c.id) as Mark;
				expect(onEdge(m, c.tie[0]), `${mark} ${c.id} tie at ${c.tie[0]}`).toBe(true);
				if (mark !== 'dot' && !(m.shape === 'ring' && m.on === 'point')) expect(crosses(c.tie[0], c.tie[1], m.target)).toBe(false);
				expect(overlap(c, m.target)).toBe(false);
			}
		});
	}

	it('takes a control on a toolbar out through the near edge, so its leader crosses no neighbor', () => {
		// Two pills on the picture's top row; the lane is on the right, and the second pill sits between the first and it.
		const target = { kind: 'region', x0: 0.66, y0: 0.01, x1: 0.72, y1: 0.05 } as const;
		const neighbor = { kind: 'region', x0: 0.76, y0: 0.01, x1: 0.84, y1: 0.05 } as const;
		// An underline sits under its words, so it cannot leave upward without crossing them: it keeps the level run.
		for (const mark of MARK_STYLES.filter((m) => m !== 'underline')) {
			const out = layout({ placement: gallery, composition: 'gallery', lanes: [lanes[1]], callouts: [{ ...callout('a', 1, target, 200, 40), mark }] });
			expect(out.style, mark).toBe('leader');
			const l = out.leaders[0];
			const [x0, y0] = [gallery.box.x + neighbor.x0 * 880, gallery.box.y + neighbor.y0 * 550];
			const pill = { x: x0, y: y0, w: 0.08 * 880, h: 0.04 * 550 };
			for (const [a, b] of segments([...l.onPicture, ...l.offPicture])) expect(crosses(a, b, pill), mark).toBe(false);
			// It leaves the mark's top edge and goes straight up, out of the picture.
			expect(l.onPicture.length === 0 || l.onPicture[1][1] === gallery.box.y, mark).toBe(true);
		}
		// FALSIFIABLE: the same pill in the middle of the picture leaves sideways, level, as before.
		const mid = layout({ placement: gallery, composition: 'gallery', lanes: [lanes[1]], callouts: [callout('a', 1, { kind: 'region', x0: 0.8, y0: 0.45, x1: 0.87, y1: 0.49 })] });
		expect(mid.leaders[0].onPicture[0][1]).toBe(mid.leaders[0].onPicture[1][1]);
	});

	it('leaves the spot a point names clear: every mark but the dot keeps its ink off the middle', () => {
		const p = { kind: 'point', x: 0.5, y: 0.5 } as const;
		for (const mark of MARK_STYLES) {
			const out = layout({ placement: gallery, composition: 'clean', callouts: [{ ...callout('a', 1, p), mark }] });
			const m = out.marks[0];
			const b = markBounds(m);
			const cx = m.target.x + m.target.w / 2;
			const cy = m.target.y + m.target.h / 2;
			// The ink's nearest reach to the spot: a ring's or a frame's is r away, an underline's below it.
			const reach = m.shape === 'dot' ? 0 : m.shape === 'underline' ? m.y - cy : m.shape === 'ring' ? m.rx : Math.min(cx - b.x, cy - b.y);
			if (mark === 'dot') expect(reach).toBe(0);
			else expect(reach, mark).toBeGreaterThanOrEqual(12);
		}
	});

	it('takes a box on a span and a ring on a point unless told, and clamps opacity to 10%..100%', () => {
		const out = layout({
			placement: gallery,
			composition: 'clean',
			callouts: [
				{ ...callout('a', 1, 'C3-D4'), opacity: 0.6 },
				{ ...callout('b', 2, 'F6'), opacity: 0 },
				{ ...callout('c', 3, 'G7'), opacity: 7 },
			],
		});
		expect(out.marks.map((m) => [m.shape, m.opacity])).toEqual([
			['box', 0.6],
			['ring', 0.1],
			['ring', 1],
		]);
	});

	it('crosses: a segment through a rectangle crosses it; one along its edge or outside does not', () => {
		const r = { x: 10, y: 10, w: 20, h: 20 };
		expect(crosses([0, 20], [40, 20], r)).toBe(true);
		expect(crosses([0, 10], [40, 10], r)).toBe(false);
		expect(crosses([0, 0], [8, 40], r)).toBe(false);
		expect(edgeNearest({ shape: 'box', ...r, radius: 0, id: 'a', n: 1, ink: 'light', opacity: 1, on: 'region', target: r }, [0, 15])).toEqual([10, 15]);
	});
});

describe('busy pictures', () => {
	// A 1600x900 screenshot, full-bleed: a toolbar of words along the top (rows 0-2 of 18), an editor of text down the left
	// half (busy), and an empty preview on the right (flat).
	const bleed = place({ w: 1600, h: 900 }, { x: 0, y: 0, w: 1600, h: 900 }, { mode: 'cover' });
	const cols = 32;
	const rows = 18;
	const cells = Array.from({ length: cols * rows }, (_, i) => {
		const c = i % cols;
		const r = Math.floor(i / cols);
		if (r < 2) return 7; // the toolbar
		if (c < 15 && r < 13 && (r % 2 === 0 || c < 10)) return 6; // the editor's lines of text
		return 0;
	});
	const texture = { cols, rows, cells };
	const editor = { kind: 'region', x0: 0.01, y0: 0.12, x1: 0.455, y1: 0.6 } as const;
	const card = { x: 64, y: 700, w: 1472, h: 170 };

	it('sets a chip on a flat spot, not on the toolbar or the words, when it knows the texture', () => {
		const without = layout({ placement: bleed, composition: 'full-bleed', obstacles: [card], callouts: [callout('ed', 1, editor, 200, 44)] });
		const withT = layout({ placement: bleed, composition: 'full-bleed', obstacles: [card], texture, callouts: [callout('ed', 1, editor, 200, 44)] });
		expect(without.style).toBe('chip');
		expect(withT.style).toBe('chip');
		// FALSIFIABLE: without the texture the chip takes the first spot that fits, above the region, on the toolbar.
		expect(busyness(texture, bleed, without.chips[0])).toBeGreaterThan(FLAT);
		expect(busyness(texture, bleed, withT.chips[0])).toBeLessThanOrEqual(FLAT);
		expect(overlap(withT.chips[0], card)).toBe(false);
	});

	it('reads a texture from pixels: flat is 0, text-like stripes are busy', () => {
		const w = 64;
		const h = 32;
		const data = new Float32Array(w * h);
		for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = x < 32 ? (y % 2 ? 0.02 : 1) : 1;
		const t = textureOf({ w, h, data }, 8);
		expect(t.cols).toBe(8);
		expect(t.rows).toBe(4);
		expect(t.cells.slice(0, 4).every((v) => v >= 5)).toBe(true);
		expect(t.cells.slice(4, 8)).toEqual([0, 0, 0, 0]);
	});

	it('never sets a leader label over the slide’s own words in its lane: the slide takes pins instead', () => {
		const words = { x: 60, y: 420, w: 300, h: 120 };
		const out = layout({ placement: gallery, composition: 'gallery', lanes, obstacles: [words], callouts: [callout('a', 1, 'A4')] });
		expect(out.fallback).toEqual({ from: 'leader', reason: 'no-room' });
		// FALSIFIABLE: with the words elsewhere, the same callout takes its leader.
		expect(layout({ placement: gallery, composition: 'gallery', lanes, obstacles: [{ ...words, y: 700 }], callouts: [callout('a', 1, 'A4')] }).style).toBe('leader');
	});
});

describe('checker fixes', () => {
	it('never turns a leader off the slide: a picture flush with its top and bottom keeps the level route', () => {
		// A split panel: the picture runs the slide's full height, edge to edge; the lane is the text column on the left.
		const split = place({ w: 525, h: 720 }, { x: 755, y: 0, w: 525, h: 720 }, { mode: 'cover' });
		const lane: Lane = { side: 'left', x: 0, y: 0, w: 740, h: 720 };
		const bounds = { x: 0, y: 0, w: 1280, h: 720 };
		const toolbar = { kind: 'region', x0: 0.2, y0: 0.005, x1: 0.35, y1: 0.05 } as const;
		const out = layout({ placement: split, composition: 'split', lanes: [lane], bounds, callouts: [callout('a', 1, toolbar, 200, 40)] });
		expect(out.style).toBe('leader');
		for (const [x, y] of [...out.leaders[0].onPicture, ...out.leaders[0].offPicture]) {
			expect(y, `y ${y}`).toBeGreaterThanOrEqual(0);
			expect(y).toBeLessThanOrEqual(720);
			expect(x).toBeGreaterThanOrEqual(0);
		}
		// FALSIFIABLE: with no bounds, the same leader turns above the slide.
		const loose = layout({ placement: split, composition: 'split', lanes: [lane], callouts: [callout('a', 1, toolbar, 200, 40)] });
		expect(Math.min(...loose.leaders[0].offPicture.map((p) => p[1]))).toBeLessThan(0);
	});

	it('clamps the turn to the room the slide leaves above the picture', () => {
		// 9px above the picture: room to turn (8), not the 10 the turn takes unclamped.
		const near = place({ w: 880, h: 550 }, { x: 400, y: 9, w: 880, h: 550 }, { mode: 'contain' });
		const out = layout({
			placement: near,
			composition: 'gallery',
			lanes: [{ side: 'right', x: 1300, y: 9, w: 280, h: 550 }],
			bounds: { x: 0, y: 0, w: 1600, h: 900 },
			callouts: [callout('a', 1, { kind: 'region', x0: 0.7, y0: 0.01, x1: 0.78, y1: 0.05 }, 200, 40)],
		});
		const ys = out.leaders[0].offPicture.map((p) => p[1]);
		expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
		expect(Math.min(...ys)).toBeLessThan(9);
	});

	it('keeps two turns in a tight room on separate lines', () => {
		// 9px above the picture and two toolbar marks leaving through the top: the turns share 6px, so they split it.
		const near = place({ w: 880, h: 550 }, { x: 400, y: 9, w: 880, h: 550 }, { mode: 'contain' });
		const out = layout({
			placement: near,
			composition: 'gallery',
			lanes: [{ side: 'right', x: 1300, y: 9, w: 280, h: 550 }],
			bounds: { x: 0, y: 0, w: 1600, h: 900 },
			callouts: [
				callout('a', 1, { kind: 'region', x0: 0.7, y0: 0.01, x1: 0.78, y1: 0.05 }, 200, 40),
				callout('b', 2, { kind: 'region', x0: 0.66, y0: 0.01, x1: 0.69, y1: 0.05 }, 200, 40),
			],
		});
		const bands = out.leaders.map((l) => Math.min(...l.offPicture.map((p) => p[1])));
		expect(bands).toHaveLength(2);
		for (const b of bands) expect(b).toBeGreaterThanOrEqual(0);
		// FALSIFIABLE: the plain clamp put both on y=3.
		expect(Math.abs(bands[0] - bands[1])).toBeGreaterThanOrEqual(3);
	});

	it('starts a leader and a chip tie on a bracket arm, never in the open middle of a side', () => {
		const onArm = (m: Mark, p: Pt) => {
			if (m.shape !== 'brackets') throw new Error('brackets');
			const a = Math.min(m.arm, (m.w - 3) / 2, (m.h - 3) / 2);
			const sideX = Math.abs(p[0] - m.x) < 0.01 || Math.abs(p[0] - m.x - m.w) < 0.01;
			const v = sideX ? p[1] - m.y : p[0] - m.x;
			const len = sideX ? m.h : m.w;
			return v <= a + 1.5 || v >= len - a - 1.5;
		};
		// A tall, wide region: its arms are 40px on sides of hundreds, so a side's middle is far from any ink.
		const big = { kind: 'region', x0: 0.6, y0: 0.2, x1: 0.9, y1: 0.8 } as const;
		const lead = layout({ placement: gallery, composition: 'gallery', lanes, callouts: [{ ...callout('a', 1, big), mark: 'brackets' }] });
		const run = lead.leaders[0].onPicture.length ? lead.leaders[0].onPicture : lead.leaders[0].offPicture;
		expect(onArm(lead.marks[0], run[0]), `leader at ${run[0]}`).toBe(true);
		const toolbar = { kind: 'region', x0: 0.7, y0: 0.01, x1: 0.82, y1: 0.05 } as const;
		const short = layout({ placement: gallery, composition: 'gallery', lanes: [lanes[1]], callouts: [{ ...callout('a', 1, toolbar), mark: 'brackets' }] });
		expect(onArm(short.marks[0], short.leaders[0].onPicture[0] ?? short.leaders[0].offPicture[0])).toBe(true);
		const bleed = place({ w: 3200, h: 2000 }, { x: 0, y: 0, w: 1600, h: 900 }, { mode: 'cover' });
		const chip = layout({ placement: bleed, composition: 'full-bleed', callouts: [{ ...callout('a', 1, { kind: 'region', x0: 0.3, y0: 0.2, x1: 0.6, y1: 0.5 }), mark: 'brackets' }] });
		expect(chip.style).toBe('chip');
		expect(onArm(chip.marks[0], chip.chips[0].tie[0]), `tie at ${chip.chips[0].tie[0]}`).toBe(true);
		// FALSIFIABLE: the same middle-of-side point is not on an arm.
		const m = lead.marks[0];
		if (m.shape === 'brackets') expect(onArm(m, [m.x, m.y + m.h / 2])).toBe(false);
	});

	it('keeps a phone screenshot’s texture inside the cap the page reads', () => {
		const w = 195;
		const h = 422; // a 390x844 phone screenshot, sampled at half size
		const t = textureOf({ w, h, data: new Float32Array(w * h).fill(1) }, 32);
		expect(t.rows).toBeLessThanOrEqual(TEXTURE_MAX);
		expect(t.cols).toBeLessThanOrEqual(TEXTURE_MAX);
		expect(t.cells).toHaveLength(t.cols * t.rows);
	});
});

describe('the slide is the edge', () => {
	const slide = { x: 0, y: 0, w: 1600, h: 900 };

	// FALSIFIABLE: the old column sat 16px into its lane (GAP + 6), hugging the picture.
	it('a leader label column sits 3% of the slide width into its lane', () => {
		const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
		const out = layout({
			placement: gallery,
			composition: 'gallery',
			lanes: [{ side: 'right', x: 1300, y: 200, w: 280, h: 550 }],
			bounds: slide,
			callouts: [callout('a', 1, { kind: 'point', x: 0.9, y: 0.4 }, 160, 40)],
		});
		expect(out.style).toBe('leader');
		expect(out.labels[0].x).toBeGreaterThanOrEqual(1300 + 0.03 * 1600 - 0.01);
		expect(out.labels[0].x + out.labels[0].w).toBeLessThanOrEqual(1300 + 280);
	});

	// A cover picture cropped by the slide: its box runs past the slide's foot. FALSIFIABLE: chips were kept inside the
	// box only, so the first choice, below the mark, landed off the slide.
	it('a chip on a full-bleed picture stays on the slide', () => {
		const bleed = place({ w: 3200, h: 2000 }, { x: 0, y: 0, w: 1600, h: 1000 }, { mode: 'cover' });
		const out = layout({
			placement: bleed,
			composition: 'full-bleed',
			bounds: slide,
			callouts: [callout('a', 1, { kind: 'region', x0: 0.3, y0: 0.8, x1: 0.45, y1: 0.86 }, 200, 40)],
		});
		expect(out.style).toBe('chip');
		const c = out.chips[0];
		expect(c.y + c.h, `chip foot at ${c.y + c.h}`).toBeLessThanOrEqual(900);
		expect(c.x).toBeGreaterThanOrEqual(0);
	});

	// The slide's safe area (inside its padding) is preferred: a chip near the slide's foot goes up into it rather than
	// sitting in the outer margin. FALSIFIABLE: without `safe`, the chip below the mark sits in the bottom margin.
	it('a chip prefers the slide safe area when it fits there', () => {
		const bleed = place({ w: 3200, h: 1800 }, slide, { mode: 'cover' });
		const safe = { x: 64, y: 48, w: 1472, h: 804 };
		const spot = { kind: 'region', x0: 0.3, y0: 0.87, x1: 0.45, y1: 0.9 } as const;
		const loose = layout({ placement: bleed, composition: 'full-bleed', bounds: slide, callouts: [callout('a', 1, spot, 200, 40)] });
		expect(loose.chips[0].y + loose.chips[0].h, 'witness: with no safe area the chip sits in the margin').toBeGreaterThan(852);
		const out = layout({ placement: bleed, composition: 'full-bleed', bounds: slide, safe, callouts: [callout('a', 1, spot, 200, 40)] });
		const c = out.chips[0];
		expect(c.y + c.h, `chip foot at ${c.y + c.h}`).toBeLessThanOrEqual(852);
		expect(c.y).toBeGreaterThanOrEqual(48);
	});

	// FALSIFIABLE: a frame at the slide's top-right corner put its number's center on the corner, half off the slide.
	it('a number on a mark at the slide edge moves in until it is on the slide', () => {
		const bleed = place({ w: 3200, h: 1800 }, slide, { mode: 'cover' });
		const out = layout({ placement: bleed, composition: 'full-bleed', bounds: slide, style: 'pin', callouts: [callout('a', 1, { kind: 'region', x0: 0.9, y0: 0, x1: 1, y1: 0.08 })] });
		const b = out.badges[0];
		expect(b.x + b.r, `number reaches x=${b.x + b.r}`).toBeLessThanOrEqual(1600);
		expect(b.y - b.r, `number reaches y=${b.y - b.r}`).toBeGreaterThanOrEqual(0);
	});
});

// Owner, 2026-12-12: every callout marked `spotlight` is lit. FALSIFIABLE: the old layout lit only the first, so the
// overlay's mask had one opening.
describe('several spotlights', () => {
	it('lights every spotlit callout under one dim', () => {
		const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
		const out = layout({
			placement: gallery,
			composition: 'clean',
			callouts: [{ ...callout('a', 1, 'B2-C3'), spotlight: true }, callout('b', 2, 'E2'), { ...callout('c', 3, 'F6-G7'), spotlight: true }],
		});
		expect(out.spotlights.map((s) => s.id)).toEqual(['a', 'c']);
		const svg = overlaySvg(out, { width: 1600, height: 900 });
		expect(svg.match(/class="cartiglio-dim"/g)?.length).toBe(1);
		const mask = svg.slice(svg.indexOf('<mask'), svg.indexOf('</mask>'));
		expect(mask.match(/fill="black"/g)?.length).toBe(2);
	});
});
