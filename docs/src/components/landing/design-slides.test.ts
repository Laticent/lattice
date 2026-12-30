// @vitest-environment node
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { MEMO_LINES, MEMO_TITLE } from './memo-figures';
import { DESIGN_BODY, DESIGN_LAYOUTS, designSlide } from './room-decks';

const require = createRequire(import.meta.url);
const { createEngine } = require('../../../../lib/engine/index.js') as { createEngine: () => { render: (md: string) => { html: string } } };
const { lintText } = require('../../../../lib/authoring/lint.js') as { lintText: (md: string) => { rule: string; severity: string; slide: number }[] };
// jsdom ships no types; this is the one call the test makes.
const { JSDOM } = require('jsdom') as { JSDOM: new (html: string) => { window: { document: Document } } };

// The Thursday scene shows ONE slide in three layouts (#4224), and the page's claim is that only the
// design changes. These tests pin the claim twice: in the source (one body under three `@meta` lines)
// and in what the engine draws from it (the same headline, labels and figures, and nothing more than
// a chart's own scale). A layout that drops, rounds or rewrites a figure fails here.

/** What a reader sees on a rendered slide: its headline, its lines as [label, figure], and every other word. */
function drawn(deck: string) {
	const doc = new JSDOM(createEngine().render(deck).html).window.document;
	const slides = [...doc.querySelectorAll('section')];
	const slide = slides[0];
	const run = (el: Element) => [...el.querySelectorAll('tspan')].map((t) => t.textContent).join(' ');
	// A chart labels mark N twice: its name (`.cart-cat`) and its figure. A list row is the name, then the figure in code.
	const marks = [...slide.querySelectorAll('svg text[data-mark-for]')];
	const pairs: [string, string][] = marks.length
		? marks.filter((t) => t.matches('.cart-cat')).map((name) => {
				const figure = marks.find((t) => t !== name && t.getAttribute('data-mark-for') === name.getAttribute('data-mark-for'));
				return [run(name), figure ? run(figure) : ''];
			})
		: [...slide.querySelectorAll('li')].map((li) => [[...li.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim(), li.querySelector('code')?.textContent ?? '']);
	// Every other drawn word: not the headline, not a line, not the chart's spoken title and description.
	const extra: string[] = [];
	const walk = doc.createTreeWalker(slide, 4);
	for (let n = walk.nextNode(); n; n = walk.nextNode()) {
		const text = n.textContent?.trim();
		if (text && !n.parentElement?.closest('h2, li, svg text[data-mark-for], title, desc, style')) extra.push(text);
	}
	return { slides: slides.length, title: slide.querySelector('h2')?.textContent, pairs, extra, spoken: slide.querySelector('svg desc')?.textContent ?? null };
}

/** A figure as a number of millions: `−$1.2M` is -1.2. */
const millions = (figure: string) => Number(figure.replace('−', '-').replace(/[$M+]/g, ''));

describe('the memo slide in three layouts', () => {
	it('is one body under three @meta lines', () => {
		const metas = DESIGN_LAYOUTS.map((l) => {
			const [first, ...rest] = designSlide(l.meta).split('\n');
			expect(rest.join('\n'), l.id).toBe(`\n${DESIGN_BODY}`);
			return first;
		});
		expect(metas).toEqual(['<!-- @meta{waterfall} -->', '<!-- @meta{bar, class=row} -->', '<!-- @meta{list-tabular, class=metric} -->']);
	});

	it('names the three layouts in plain words, once each', () => {
		expect(DESIGN_LAYOUTS.map((l) => l.label)).toEqual(['Waterfall', 'Bars', 'Table']);
		expect(new Set(DESIGN_LAYOUTS.map((l) => l.id)).size).toBe(3);
	});

	// The waterfall draws a scale beside its bars; no other layout draws a word the others lack.
	const SCALE = ['$0', '$5M', '$10M', '$15M'];
	for (const l of DESIGN_LAYOUTS)
		it(`${l.label}: the engine draws the same headline, six labels and six figures`, () => {
			const d = drawn(designSlide(l.meta));
			expect(d.slides).toBe(1);
			expect(d.title).toBe(MEMO_TITLE);
			expect(d.pairs).toEqual(MEMO_LINES);
			expect(d.extra).toEqual(l.id === 'waterfall' ? [...SCALE, '1'] : ['1']);
		});

	// A chart is one image to a screen reader, so its description has to carry the lines the table spells out.
	it('each chart says every line aloud; the table is plain text', () => {
		for (const l of DESIGN_LAYOUTS) {
			const { spoken } = drawn(designSlide(l.meta));
			if (l.id === 'table') expect(spoken).toBeNull();
			else for (const [label, figure] of MEMO_LINES) expect(spoken, `${l.id}: ${label}`).toContain(`${label} ${figure}`);
		}
	});

	// The failing arm: the comparison above does see a figure that differs in one layout.
	it('can fail: one changed figure in one layout is caught', () => {
		const d = drawn(designSlide('bar, class=row').replace('+$0.8M', '+$0.9M'));
		expect(d.pairs).not.toEqual(MEMO_LINES);
		expect(d.pairs[2]).toEqual(['Price', '+$0.9M']);
	});

	it('each layout is a clean one-slide deck for the linter', () => {
		for (const l of DESIGN_LAYOUTS) expect(lintText(designSlide(l.meta)), l.id).toEqual([]);
	});

	// The failing arm: the linter does speak up for this content. Six rows is the table's limit on a
	// laptop, and a mistyped layout name is an error.
	it('can fail: a seventh line overfills the table, and a mistyped layout is an error', () => {
		const seven = designSlide('list-tabular, class=metric').replace('- This year', '- Services `+$0.2M`\n- This year');
		expect(lintText(seven).map((f) => [f.rule, f.severity])).toEqual([['capacity-scale', 'warning']]);
		expect(lintText(designSlide('waterfal')).map((f) => f.severity)).toContain('error');
	});
});

describe('the memo figures', () => {
	const [first, ...rest] = MEMO_LINES.map(([, figure]) => millions(figure));
	const last = rest.pop() as number;

	it('add up: last year plus the four changes is this year', () => {
		expect(MEMO_LINES.map(([label]) => label)).toEqual(['Last year', 'New customers', 'Price', 'Churn', 'Currency', 'This year']);
		expect(rest.reduce((sum, change) => sum + change, first)).toBeCloseTo(last, 9);
		expect([first, last]).toEqual([12, 14.6]);
	});

	it('back the headline: 22% growth, led by new customers', () => {
		expect(Math.round((last / first - 1) * 100)).toBe(22);
		expect(MEMO_TITLE).toBe('Revenue grew 22%, led by new customers.');
		const largest = MEMO_LINES.slice(1, -1).reduce((a, b) => (millions(b[1]) > millions(a[1]) ? b : a));
		expect(largest[0]).toBe('New customers');
	});
});
