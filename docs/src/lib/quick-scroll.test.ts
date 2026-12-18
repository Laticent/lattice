import { describe, expect, it } from 'vitest';
import { type Box, boxChanged, EDGE_SLOP, edgeState, endTarget, fits, GAP, INSET, layoutFor, offTarget, pastEndRoom, place, SIZE } from './quick-scroll';

const pane: Box = { left: 0, top: 100, right: 600, bottom: 800 };

describe('edgeState', () => {
	it('earns the control only past two screens of content', () => {
		expect(edgeState(0, 1400, 700).long).toBe(false); // exactly two screens
		expect(edgeState(0, 1401, 700).long).toBe(true);
		expect(edgeState(0, 900, 0).long).toBe(false); // a hidden pane measures 0
	});
	it('hides the arrow for the end you are already at, within the slop', () => {
		expect(edgeState(EDGE_SLOP, 3000, 700)).toMatchObject({ atTop: true, atBottom: false });
		expect(edgeState(EDGE_SLOP + 1, 3000, 700)).toMatchObject({ atTop: false, atBottom: false });
		expect(edgeState(2300 - EDGE_SLOP, 3000, 700)).toMatchObject({ atTop: false, atBottom: true });
	});
});

// The Studio's editors scroll past their content on purpose, so "the bottom" is the top of the last slide they name, not
// the scroll range's end (owner, 2026-12-18: the jump overshot into that give).
describe('endTarget', () => {
	// A 3000 px document in a 700 px pane: the range ends at 2300.
	it('is the scroll range end when the pane names nothing', () => {
		expect(endTarget(0, 3000, 700)).toBe(2300);
		expect(endTarget(0, 3000, 700, null)).toBe(2300);
		expect(endTarget(0, 3000, 700, { top: Number.NaN, bottom: 2400 })).toBe(2300);
		expect(endTarget(0, 500, 700)).toBe(0); // shorter than the pane: nowhere to go
	});
	it("is the named last slide's top, short of the real end", () => {
		expect(endTarget(0, 3000, 700, { top: 2050, bottom: 2400 })).toBe(2050);
		expect(endTarget(0, 3000, 700, { top: 2050.6, bottom: 2400 })).toBe(2051); // whole px, as scrollTop settles
	});
	it('stays inside the scroll range', () => {
		expect(endTarget(0, 3000, 700, { top: 2900, bottom: 2990 })).toBe(2300);
		expect(endTarget(0, 3000, 700, { top: -40, bottom: 200 })).toBe(0);
	});
	it('a last slide taller than the pane: its top first, then its bottom at the pane bottom, never the give', () => {
		const tall = { top: 1000, bottom: 2500 }; // 1500 px slide, then 500 px of give
		expect(endTarget(0, 3000, 700, tall)).toBe(1000);
		expect(endTarget(1000 - EDGE_SLOP, 3000, 700, tall)).toBe(1800); // at its top: on to its bottom
		expect(endTarget(1500, 3000, 700, tall)).toBe(1800);
		// A slide that fits the pane keeps its top as the end wherever the pane is, so a second press never overshoots.
		expect(endTarget(2050, 3000, 700, { top: 2050, bottom: 2400 })).toBe(2050);
	});
});

describe('edgeState with a named end', () => {
	const named = { end: 2050, extent: 2400 };
	it('counts the named end, and the give below it, as the bottom', () => {
		expect(edgeState(2050 - EDGE_SLOP - 1, 3000, 700, undefined, named).atBottom).toBe(false);
		expect(edgeState(2050 - EDGE_SLOP, 3000, 700, undefined, named).atBottom).toBe(true);
		expect(edgeState(2200, 3000, 700, undefined, named).atBottom).toBe(true);
	});
	it('without one, only the scroll range end is the bottom (the preview and the reading view)', () => {
		expect(edgeState(2050, 3000, 700).atBottom).toBe(false);
	});
	it("judges 'long' by where the content ends, not by the give added past it", () => {
		// 1300 px of content and 700 px of room in a 700 px pane: under two screens of content, so no control.
		expect(edgeState(0, 2000, 700, undefined, { end: 1100, extent: 1300 }).long).toBe(false);
		expect(edgeState(0, 2000, 700).long).toBe(true); // what the give alone used to earn
		expect(edgeState(0, 2500, 700, undefined, { end: 1600, extent: 1401 }).long).toBe(true);
	});
});

describe('offTarget', () => {
	it('re-aims a jump that lands short of its target or past it, beyond the slop', () => {
		expect(offTarget(2050, 2050)).toBe(false);
		expect(offTarget(2050 - EDGE_SLOP, 2050)).toBe(false);
		expect(offTarget(2050 + EDGE_SLOP, 2050)).toBe(false);
		expect(offTarget(2050 - EDGE_SLOP - 1, 2050)).toBe(true); // short: lines above measured taller than estimated
		expect(offTarget(2050 + EDGE_SLOP + 1, 2050)).toBe(true); // past: they measured shorter, the target moved up
	});
});

describe('pastEndRoom', () => {
	it('leaves room for the last block to reach the pane top, as scrollPastEnd does', () => {
		expect(pastEndRoom(3000, 250, 750)).toBe(500);
		expect(pastEndRoom(3000, 249.4, 750)).toBe(501); // rounded up: never a pixel short
	});
	it('adds none to content that fits the pane, so a short deck ends flush', () => {
		expect(pastEndRoom(700, 250, 750)).toBe(0);
		expect(pastEndRoom(750, 250, 750)).toBe(0);
	});
	it('adds none when the last block is as tall as the pane, or the pane has no height yet', () => {
		expect(pastEndRoom(3000, 900, 750)).toBe(0);
		expect(pastEndRoom(3000, 250, 0)).toBe(0);
	});
});

describe('layoutFor', () => {
	it('gives a mouse the rail and a touch screen the stack', () => {
		expect(layoutFor(false)).toBe('rail');
		expect(layoutFor(true)).toBe('stack');
	});
});

describe('place', () => {
	it('rail: up at the top, down at the bottom, both in one column clear of the scrollbar', () => {
		const p = place(pane, 10, 'rail');
		const x = pane.right - 10 - INSET - SIZE.rail;
		expect(p).toEqual({ up: { x, y: pane.top + INSET }, down: { x, y: pane.bottom - INSET - SIZE.rail }, size: SIZE.rail, layout: 'rail' });
		expect(fits(p, pane)).toBe(true);
	});

	it('stack: both bottom-right at the 44px touch size, up above down', () => {
		const p = place(pane, 0, 'stack');
		expect(p.size).toBe(44);
		expect(p.down.y).toBe(pane.bottom - INSET - 44);
		expect(p.up.y).toBe(p.down.y - GAP - 44);
		expect(p.up.x).toBe(p.down.x);
	});

	it('lifts the bottom button(s) above a floating control in their column', () => {
		const fab: Box = { left: 450, top: 740, right: 590, bottom: 784 };
		for (const layout of ['rail', 'stack'] as const) {
			const p = place(pane, 0, layout, [fab]);
			expect(p.down.y + p.size).toBe(fab.top - GAP);
			expect(fits(p, pane)).toBe(true);
		}
	});

	it('drops the rail top button below a control pinned at the top of its column', () => {
		const chip: Box = { left: 540, top: 104, right: 600, bottom: 140 };
		const p = place(pane, 0, 'rail', [chip]);
		expect(p.up.y).toBe(chip.bottom + GAP);
	});

	it('ignores a control outside the column', () => {
		const left: Box = { left: 0, top: 740, right: 200, bottom: 790 };
		expect(place(pane, 0, 'rail', [left])).toEqual(place(pane, 0, 'rail'));
	});

	it('falls back to the stack in a pane too short for a rail', () => {
		const short: Box = { left: 0, top: 0, right: 400, bottom: SIZE.rail * 4 };
		expect(place(short, 0, 'rail').layout).toBe('stack');
	});

	it('reports a placement that would spill out of a crowded pane as not fitting', () => {
		const tall: Box = { left: 450, top: 150, right: 600, bottom: 790 };
		expect(fits(place(pane, 0, 'stack', [tall]), pane)).toBe(false);
	});
});

describe('boxChanged', () => {
	const box: Box = { left: 0, top: 103, right: 393, bottom: 659 };
	it('reads the same box as no change: the observer\'s first callback after observe()', () => {
		expect(boxChanged(box, { ...box })).toBe(false);
	});
	it('ignores subpixel noise', () => {
		expect(boxChanged(box, { left: 0.2, top: 103.3, right: 392.8, bottom: 659.4 })).toBe(false);
	});
	it('reads a resize or a move as a change', () => {
		expect(boxChanged(box, { ...box, bottom: 600 })).toBe(true);
		expect(boxChanged(box, { ...box, left: 40, right: 433 })).toBe(true);
	});
});
