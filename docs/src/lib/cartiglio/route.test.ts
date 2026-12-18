// Leaders, routed: the fixed templates draw first, and when their lines tangle (cross, share a run, or run through
// another mark or a label) Trama's fixed-positions router draws every leader between fixed boxes, so none runs through
// a mark or a label or along another, and they cross as few as they can. Each case here is one the templates alone got
// wrong, kept as the proof; the last two cover the router deferring to a worker.
import { describe, expect, it } from 'vitest';
import { graphLayoutKernel } from '../trama/index.js';
import type { Spot } from './address.js';
import { place, type Rect } from './fit.js';
import { type CalloutInput, crosses, type Lane, type Layout, type LayoutInput, type LeaderRouter, layout as layoutOf, type Mark, markBounds, type Pt, type RouteArgs } from './layout.js';

const router = graphLayoutKernel();
const layout = (input: LayoutInput) => layoutOf({ router, ...input });

const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
const lanes: Lane[] = [
	{ side: 'left', x: 40, y: 200, w: 340, h: 550 },
	{ side: 'right', x: 1300, y: 200, w: 280, h: 550 },
];
const region = (x0: number, y0: number, x1: number, y1: number): Spot => ({ kind: 'region', x0, y0, x1, y1 });
const callout = (id: string, n: number, spot: Spot, extra: Partial<CalloutInput> = {}): CalloutInput => ({
	id,
	n,
	spot,
	ink: 'light',
	label: { w: 200, h: 40 },
	...extra,
});

/** A leader's whole line, mark to label. */
const lineOf = (out: Layout, id: string): Pt[] => {
	const l = out.leaders.find((x) => x.id === id);
	if (!l) throw new Error(`no leader ${id}`);
	return l.onPicture.length ? [...l.onPicture, ...l.offPicture.slice(1)] : [...l.offPicture];
};
const segments = (pts: readonly Pt[]) => pts.slice(1).map((p, i) => [pts[i], p] as const);
/** Two segments that cross through both their insides (a touch at an end does not count). */
const cross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
	const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
	const s = (v: number) => (v > 1e-6 ? 1 : v < -1e-6 ? -1 : 0);
	return s(o(c, d, a)) * s(o(c, d, b)) < 0 && s(o(a, b, c)) * s(o(a, b, d)) < 0;
};
const crossings = (out: Layout) => {
	let n = 0;
	const lines = out.leaders.map((l) => lineOf(out, l.id));
	for (let i = 0; i < lines.length; i++)
		for (let j = i + 1; j < lines.length; j++) for (const [a, b] of segments(lines[i])) for (const [c, d] of segments(lines[j])) if (cross(a, b, c, d)) n++;
	return n;
};
const square = (pts: readonly Pt[]) => segments(pts).every(([a, b]) => Math.abs(a[0] - b[0]) < 0.01 || Math.abs(a[1] - b[1]) < 0.01);

describe('routed leaders', () => {
	it('crosses no other leader where the templates crossed two, and draws the same lines every time', () => {
		// A control on the top edge and one beside it: the first took the template's way round the top, the second's
		// level run met it in the margin.
		const input: LayoutInput = {
			placement: gallery,
			composition: 'gallery',
			lanes,
			callouts: [callout('a', 1, region(0.92, 0.011, 0.99, 0.051)), callout('b', 2, region(0.763, 0.028, 0.853, 0.068))],
		};
		const out = layout(input);
		expect(out.style).toBe('leader');
		expect(crossings(out)).toBe(0);
		// Deterministic: the same input draws the same lines (#32).
		expect(layout(input)).toEqual(out);
	});

	it('never runs a leader through another mark, or through a label', () => {
		// Two frames level with each other: the far one's level run went straight through the near one.
		const out = layout({
			placement: gallery,
			composition: 'gallery',
			lanes,
			callouts: [callout('a', 1, region(0.885, 0.513, 0.927, 0.553)), callout('b', 2, region(0.718, 0.514, 0.759, 0.554))],
		});
		expect(out.style).toBe('leader');
		for (const l of out.leaders) {
			for (const [a, b] of segments(lineOf(out, l.id))) {
				for (const m of out.marks) if (m.id !== l.id) expect(crosses(a, b, markBounds(m)), `${l.id} through mark ${m.id}`).toBe(false);
				for (const x of out.labels) if (x.id !== l.id) expect(crosses(a, b, x), `${l.id} through label ${x.id}`).toBe(false);
			}
		}
	});

	it('draws routed leaders in square runs, into each label’s number badge, in both lanes', () => {
		// A tangle on each side, so the router draws them all. The left lane's badge is a label's right edge, the right
		// lane's its left edge; both at the label's middle.
		const out = layout({
			placement: gallery,
			composition: 'gallery',
			lanes,
			callouts: [
				callout('a', 1, region(0.073, 0.513, 0.115, 0.553)),
				callout('b', 2, region(0.241, 0.514, 0.282, 0.554)),
				callout('c', 3, region(0.885, 0.513, 0.927, 0.553)),
				callout('d', 4, region(0.718, 0.514, 0.759, 0.554)),
			],
		});
		expect(out.style).toBe('leader');
		expect(out.routed).toBe(true);
		for (const l of out.leaders) {
			const pts = lineOf(out, l.id);
			const label = out.labels.find((x) => x.id === l.id) as Rect & { align: string };
			const badge: Pt = [label.align === 'start' ? label.x : label.x + label.w, label.y + label.h / 2];
			expect(pts.at(-1), l.id).toEqual(badge);
			// It arrives level, from the picture's side.
			const before = pts.at(-2) as Pt;
			expect(before[1], l.id).toBe(badge[1]);
			expect(Math.sign(badge[0] - before[0]), l.id).toBe(label.align === 'start' ? 1 : -1);
			expect(square(pts), `${l.id}: ${JSON.stringify(pts)}`).toBe(true);
		}
	});

	it('starts a bracket’s leader on an arm while it routes round a neighbor', () => {
		const out = layout({
			placement: gallery,
			composition: 'gallery',
			lanes,
			callouts: [callout('a', 1, region(0.885, 0.44, 0.93, 0.63)), callout('b', 2, region(0.68, 0.45, 0.78, 0.62), { mark: 'brackets' })],
		});
		expect(out.style).toBe('leader');
		const m = out.marks.find((x) => x.id === 'b') as Mark;
		if (m.shape !== 'brackets') throw new Error('brackets');
		const [x, y] = lineOf(out, 'b')[0];
		const a = Math.min(m.arm, (m.w - 3) / 2, (m.h - 3) / 2);
		const sideX = Math.abs(x - m.x) < 0.01 || Math.abs(x - m.x - m.w) < 0.01;
		const v = sideX ? y - m.y : x - m.x;
		const len = sideX ? m.h : m.w;
		expect(v <= a + 1.5 || v >= len - a - 1.5, `starts at ${x},${y}`).toBe(true);
		for (const [p, q] of segments(lineOf(out, 'b'))) expect(crosses(p, q, markBounds(out.marks[0]))).toBe(false);
	});

	it('keeps every leader on the slide while it goes round a neighbor', () => {
		// The picture's top is the slide's: no room to go round above it, so the far mark's leader goes round below.
		const flush = place({ w: 880, h: 550 }, { x: 400, y: 0, w: 880, h: 550 }, { mode: 'contain' });
		const bounds = { x: 0, y: 0, w: 1600, h: 900 };
		const out = layout({
			placement: flush,
			composition: 'gallery',
			lanes: [{ side: 'right', x: 1300, y: 0, w: 280, h: 550 }],
			bounds,
			callouts: [callout('a', 1, region(0.885, 0.3, 0.927, 0.34)), callout('b', 2, region(0.718, 0.3, 0.759, 0.34))],
		});
		expect(out.style).toBe('leader');
		for (const l of out.leaders) {
			for (const [x, y] of lineOf(out, l.id)) {
				expect(x).toBeGreaterThanOrEqual(bounds.x);
				expect(y).toBeGreaterThanOrEqual(bounds.y);
				expect(x).toBeLessThanOrEqual(bounds.x + bounds.w);
				expect(y).toBeLessThanOrEqual(bounds.y + bounds.h);
			}
		}
		for (const [p, q] of segments(lineOf(out, 'b'))) expect(crosses(p, q, markBounds(out.marks[0]))).toBe(false);
	});

	it('takes pins when no leader can be drawn clean, or tangled leaders have no router', () => {
		// A frame inside another: the inner one's leader cannot leave without crossing the outer one's ink.
		const nested = [callout('a', 1, region(0.6, 0.3, 0.9, 0.7)), callout('b', 2, region(0.7, 0.45, 0.8, 0.55))];
		const out = layout({ placement: gallery, composition: 'gallery', lanes, callouts: nested });
		expect(out.style).toBe('pin');
		expect(out.fallback).toEqual({ from: 'leader', reason: 'no-route' });
		expect(out.badges).toHaveLength(2);
		const none = layoutOf({ placement: gallery, composition: 'gallery', lanes, callouts: nested });
		expect(none.fallback).toEqual({ from: 'leader', reason: 'no-route' });
		// FALSIFIABLE: one callout alone needs no router: the template's leader stands.
		const alone = layoutOf({ placement: gallery, composition: 'gallery', lanes, callouts: [callout('a', 1, region(0.8, 0.4, 0.9, 0.5))] });
		expect(alone.style).toBe('leader');
		expect(alone.routed).toBeUndefined();
	});

	it('defers to a router that answers later: the templates stand in, then the answer lands', () => {
		const input: LayoutInput = {
			placement: gallery,
			composition: 'gallery',
			lanes,
			callouts: [callout('a', 1, region(0.885, 0.513, 0.927, 0.553)), callout('b', 2, region(0.718, 0.514, 0.759, 0.554))],
		};
		const answers = new Map<string, ReturnType<typeof router.route>>();
		const later: LeaderRouter = { route: (...args) => answers.get(JSON.stringify(args)) };
		const first = layoutOf({ ...input, router: later });
		expect(first.style).toBe('leader');
		expect(first.routing).toBeTruthy();
		expect(first.leaders).toHaveLength(2);
		// The worker's answer, as a host caches it; laid out again, the routed lines land: the same as routing at once.
		const args = first.routing as RouteArgs;
		answers.set(JSON.stringify(args), router.route(...args));
		const second = layoutOf({ ...input, router: later });
		expect(second.routing).toBeUndefined();
		expect(second.routed).toBe(true);
		expect(second.leaders).toEqual(layout(input).leaders);
	});

	it('never asks the router about leaders the templates draw clean', () => {
		let asked = 0;
		const counting: LeaderRouter = {
			route: (...args) => {
				asked++;
				return router.route(...args);
			},
		};
		const out = layoutOf({ placement: gallery, composition: 'gallery', lanes, router: counting, callouts: [callout('a', 1, region(0.8, 0.4, 0.9, 0.5)), callout('b', 2, region(0.1, 0.6, 0.2, 0.7))] });
		expect(out.style).toBe('leader');
		expect(asked).toBe(0);
	});
});
