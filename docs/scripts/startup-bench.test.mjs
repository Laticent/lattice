// The startup bench's arithmetic: which percentiles a sample can support, that a timeout counts as the slowest outcome rather
// than vanishing, and that the saved deck the probe matches on is the deck the bench seeds (#3644 E0).
import { describe, expect, it } from 'vitest';
import { savedDeck, stat, summarize, tierMismatches } from './startup-bench.mjs';

describe('stat', () => {
	it('supports p95 only from 59 runs, p90 from 29, and the median from 5', () => {
		const xs = (n) => Array.from({ length: n }, (_, i) => i + 1);
		expect(stat(xs(58), 0.95).ok).toBe(false);
		expect(stat(xs(59), 0.95).ok).toBe(true);
		expect(stat(xs(28), 0.9).ok).toBe(false);
		expect(stat(xs(29), 0.9).ok).toBe(true);
		expect(stat(xs(4), 0.5).ok).toBe(false);
		expect(stat(xs(5), 0.5).ok).toBe(true);
	});

	it('takes the median by rank and brackets it with order statistics', () => {
		const s = stat([5, 1, 4, 2, 3, 9, 8, 7, 6, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30], 0.5);
		expect(s.v).toBe(15);
		expect(s.ci[0]).toBeLessThan(15);
		expect(s.ci[1]).toBeGreaterThan(15);
	});

	it('sorts a timeout last: with most runs timed out, the median is a timeout', () => {
		expect(stat([100, Infinity, Infinity], 0.5).v).toBe(Infinity);
		expect(stat([100, 200, Infinity], 0.5).v).toBe(200);
	});
});

describe('summarize', () => {
	const run = (outcome, marks) => ({ arm: 'a', profile: 'phone', deck: 'welcome', visit: 'cold', outcome, marks });
	it('keeps every attempt: a timed-out load counts the milestones it reached and is slowest at the rest', () => {
		const [row] = summarize([run('ok', { dom: 100, clear: 300, workspace: 400 }), run('timeout', { dom: 50 }), run('ok', { dom: 120, clear: 320, workspace: 420 })]);
		expect(row.n).toBe(3);
		expect(row.completed).toBe(2);
		expect(row.dom.p50.v).toBe(100);
		expect(row.workspace.p50.v).toBe(420);
		expect(row.workspace.p90.v).toBe(Infinity);
	});

	it('gives no value for a milestone saved before the bench recorded it, instead of a timeout', () => {
		const [row] = summarize([run('ok', { clear: 300 }), run('ok', { clear: 320 }), run('timeout', {})]);
		expect(row.seen.p50.v).toBeNull();
		expect(row.clear.p50.v).toBe(320);
	});
});

describe('savedDeck', () => {
	it('has 40 slides, and the heading the probe waits for appears on exactly one of them', () => {
		const slides = savedDeck().split('\n\n---\n\n');
		expect(slides).toHaveLength(40);
		const tenth = /## (.+)/.exec(slides[9])[1];
		expect(tenth).toMatch(/^Section 10: /);
		expect(slides.filter((s) => s.includes(tenth))).toHaveLength(1);
	});

	it('scales to the 300 and 1,000-slide decks, whose slide 10 the probe still finds exactly once', () => {
		for (const n of [300, 1000]) {
			const slides = savedDeck(n).split('\n\n---\n\n');
			expect(slides).toHaveLength(n);
			const tenth = /## (.+)/.exec(slides[9])[1];
			expect(slides.filter((s) => s.includes(`## ${tenth}\n`))).toHaveLength(1);
		}
	});
});

describe('tierMismatches', () => {
	const run = (arm, visit, tier, outcome = 'ok') => ({ arm, profile: 'desktop', deck: 'welcome', visit, tier, outcome });

	it('names a cell whose arms ran on different device tiers, and only that cell', () => {
		const rs = [run('base', 'visit 1', 'full'), run('head', 'visit 1', 'full'), run('base', 'visit 2', 'full'), run('head', 'visit 2', 'lite')];
		expect([...tierMismatches(rs)]).toEqual([['desktop · welcome · visit 2', 'base full, head lite']]);
	});

	it('names a cell where one arm changed tier from round to round', () => {
		expect(tierMismatches([run('base', 'visit 1', 'full'), run('base', 'visit 1', 'lite'), run('head', 'visit 1', 'full')]).size).toBe(1);
	});

	it('counts a timed-out load, which the summary compares too', () => {
		expect(tierMismatches([run('base', 'visit 1', 'full'), run('head', 'visit 1', 'lite', 'timeout')]).size).toBe(1);
	});

	it('takes a tier the page had not decided yet for no answer, and has nothing to compare in one arm', () => {
		expect(tierMismatches([run('base', 'visit 1', null), run('base', 'visit 1', 'lite'), run('head', 'visit 1', 'lite')]).size).toBe(0);
		expect(tierMismatches([run('base', 'visit 1', 'full'), run('base', 'visit 1', 'lite')]).size).toBe(0);
	});

	it('lets a tier change from one visit to the next, and ignores records saved without a tier', () => {
		expect(tierMismatches([run('base', 'visit 1', 'full'), run('base', 'visit 2', 'lite'), run('head', 'visit 1', 'full'), run('head', 'visit 2', undefined)]).size).toBe(0);
	});
});
