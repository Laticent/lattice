import { describe, expect, it } from 'vitest';
import { READ_HYSTERESIS, READ_LINE, readingLine, readingSection, readSection } from './read';

// A panel 400 px tall over 14 sections of 120 px each, with give past the end so the last section's top reaches the
// panel's top (CodeMirror's scrollPastEnd, Compose's pastEndRoom): 13 × 120 + 400 = 1960 px of content, 1560 of scroll.
const tops = Array.from({ length: 14 }, (_, i) => i * 120);
const panel = { tops, viewport: 400, content: 13 * 120 + 400 };
const max = panel.content - panel.viewport;

describe('the reading line', () => {
	it('sits READ_LINE below the top edge all the way down', () => {
		expect(readingLine(panel, 0)).toBe(READ_LINE);
		expect(readingLine(panel, 500)).toBe(500 + READ_LINE);
		expect(readingLine(panel, max)).toBe(max + READ_LINE);
	});
	it('is clamped to the scroll range', () => {
		expect(readingLine(panel, -50)).toBe(READ_LINE);
		expect(readingLine(panel, max + 999)).toBe(max + READ_LINE);
	});
	it('never moves backward as the panel scrolls down', () => {
		let last = Number.NEGATIVE_INFINITY;
		for (let s = 0; s <= max; s += 0.5) {
			const y = readingLine(panel, s);
			expect(y).toBeGreaterThanOrEqual(last);
			last = y;
		}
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
	it('reads the section a reveal put at the top as that section, every one of them', () => {
		// A reveal puts a section's top 8 px under the panel's top edge; with give past the end, every section can sit there.
		for (let i = 0; i < tops.length; i++) expect(readSection(panel, tops[i] - 8)).toBe(i);
	});
	it('reads the last section at the end of the scroll and the first at its start', () => {
		expect(readSection(panel, max)).toBe(13);
		expect(readSection(panel, 0)).toBe(0);
	});
});

describe('a short panel with no give past its end', () => {
	// Three sections in a 700 px pane whose content ends at 650 px: it scrolls only through its bottom padding (216 px).
	const short = { tops: [6, 300, 550], viewport: 700, content: 916 };
	it('reads its last section at the very end of its scroll', () => {
		expect(readSection(short, 216)).toBe(2);
		expect(readSection(short, 216, 0)).toBe(2);
	});
	it('reads by the line everywhere else', () => {
		expect(readSection(short, 0)).toBe(0);
		expect(readSection(short, 214)).toBe(0);
	});
	it('failing arm: by the line alone, the end of its scroll still reads the first section', () => {
		expect(readingSection(short.tops, readingLine(short, 216))).toBe(0);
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
