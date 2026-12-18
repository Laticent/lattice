import { describe, expect, it } from 'vitest';
import { READ_HYSTERESIS, READ_LINE, readingLine, readingSection, readSection } from './read';

// A panel 400 px tall over 14 sections of 120 px each: 1680 px of content, 1280 px of scroll.
const tops = Array.from({ length: 14 }, (_, i) => i * 120);
const panel = { tops, viewport: 400, content: 1680 };
const max = panel.content - panel.viewport;

describe('the reading line', () => {
	it('sits READ_LINE below the top edge until the last screen of scroll', () => {
		expect(readingLine(panel, 0)).toBe(READ_LINE);
		expect(readingLine(panel, 500)).toBe(500 + READ_LINE);
		expect(readingLine(panel, max - panel.viewport)).toBe(max - panel.viewport + READ_LINE);
	});
	it('reaches the end of the content exactly at the end of the scroll', () => {
		expect(readingLine(panel, max)).toBe(panel.content);
		expect(readingLine(panel, max + 999)).toBe(panel.content);
	});
	it('never moves backward as the panel scrolls down', () => {
		let last = Number.NEGATIVE_INFINITY;
		for (let s = 0; s <= max; s += 0.5) {
			const y = readingLine(panel, s);
			expect(y).toBeGreaterThanOrEqual(last);
			last = y;
		}
	});
	it('ramps over all of the scroll when the content is under two screens', () => {
		const short = { viewport: 400, content: 600 };
		expect(readingLine(short, 0)).toBe(READ_LINE);
		expect(readingLine(short, 200)).toBe(600);
		expect(readingLine(short, 100)).toBe(100 + READ_LINE + 0.5 * (400 - READ_LINE));
	});
});

describe('the section at the line', () => {
	it('is the last section whose top is at or above it', () => {
		expect(readingSection(tops, 0)).toBe(0);
		expect(readingSection(tops, 119)).toBe(0);
		expect(readingSection(tops, 120)).toBe(1);
		expect(readingSection(tops, 99999)).toBe(13);
		expect(readingSection(tops, -50)).toBe(0);
		expect(readingSection([], 10)).toBe(-1);
	});
	it('keeps the current section within the hysteresis margin, both ways', () => {
		expect(readingSection(tops, 240 + READ_HYSTERESIS - 1, 1)).toBe(1);
		expect(readingSection(tops, 240 + READ_HYSTERESIS, 1)).toBe(2);
		expect(readingSection(tops, 120 - READ_HYSTERESIS, 1)).toBe(1);
		expect(readingSection(tops, 120 - READ_HYSTERESIS - 1, 1)).toBe(0);
	});
	it('reads the section a reveal put at the top as that section, above the last screen', () => {
		// A reveal puts a section's top 8 px under the panel's top edge. Above the last screen of scroll that is a fixed
		// point; inside it the line ramps to the bottom so the last section is reachable, and a reveal there reads lower.
		const lastScreen = max - panel.viewport;
		const above = tops.filter((t) => t - 8 <= lastScreen).length;
		expect(above).toBe(8);
		for (let i = 0; i < above; i++) expect(readSection(panel, tops[i] - 8)).toBe(i);
		expect(readSection(panel, tops[10] - 8)).toBeGreaterThan(10);
	});
	it('reads the last section at the end of the scroll and the first at its start', () => {
		expect(readSection(panel, max)).toBe(13);
		expect(readSection(panel, 0)).toBe(0);
	});
});

describe('no bounce', () => {
	// The property the preview owes the reader: a pass changes the section once per boundary, in order, and a wobble on
	// a boundary changes nothing.
	const pass = (from: number, to: number, step: number) => {
		const seen: number[] = [];
		let cur = -1;
		for (let s = from; step > 0 ? s <= to : s >= to; s += step) {
			const next = readSection(panel, s, cur);
			if (next !== cur) seen.push(next);
			cur = next;
		}
		return seen;
	};
	it('a pass down visits every section once, in order', () => {
		expect(pass(0, max, 1)).toEqual(tops.map((_, i) => i));
	});
	it('a pass up visits every section once, in reverse order', () => {
		expect(pass(max, 0, -1)).toEqual(tops.map((_, i) => 13 - i));
	});
	it('a wobble of a few px on a boundary keeps the section', () => {
		// Scroll to where the line sits exactly on section 5's top, then wobble.
		const on = tops[5] - READ_LINE;
		let cur = readSection(panel, on, -1);
		const start = cur;
		for (const d of [3, -3, 7, -7, 11, -11, 0]) cur = readSection(panel, on + d, cur);
		expect(cur).toBe(start);
	});
	// The failing arm: the same pass with no hysteresis flips on every wobble across a boundary.
	it('failing arm: without hysteresis a wobble flips the section', () => {
		const on = tops[5] - READ_LINE;
		const flips = new Set<number>();
		let cur = -1;
		for (const d of [3, -3, 3, -3]) {
			cur = readingSection(tops, readingLine(panel, on + d), cur, 0);
			flips.add(cur);
		}
		expect(flips.size).toBe(2);
	});
});
