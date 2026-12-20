import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hasMarks, TitleRuns } from './title-runs';

// A title's styled words (engineering/decisions/2026-12-20-title-text-and-runs.md). The point of the component is that
// a title's words are TEXT: the suite pins the fixed mark-to-element map, and that nothing on the path parses markup.

describe('TitleRuns', () => {
	it('draws each mark with its own element, nested in a fixed order', () => {
		const { container } = render(
			<TitleRuns
				runs={[
					{ t: 'Revenue grew; ' },
					{ t: 'costs', m: ['em'] },
					{ t: ' ' },
					{ t: 'old', m: ['s'] },
					{ t: ' ' },
					{ t: 'x', m: ['em', 'code'] },
					{ t: ' ' },
					{ t: 'u', m: ['u'] },
					{ t: 'H' },
					{ t: '2', m: ['sub'] },
					{ t: 'O e' },
					{ t: '2', m: ['sup'] },
					{ t: ' ' },
					{ t: 'hi', m: ['mark'] },
				]}
			/>,
		);
		const html = container.innerHTML.replace(/ class="[^"]*"/g, '');
		expect(html).toBe(
			'<span data-slot="title-runs">Revenue grew; <em>costs</em> <s>old</s> <em><code>x</code></em> <u>u</u>H<sub>2</sub>O e<sup>2</sup> <mark>hi</mark></span>',
		);
		expect(container.textContent).toBe('Revenue grew; costs old x uH2O e2 hi');
	});

	it('draws markup in a title as words, never as elements (HARD RULE #22)', () => {
		const { container } = render(<TitleRuns runs={[{ t: '<script>alert(1)</script><img src=x onerror=1>', m: ['em'] }]} />);
		expect(container.querySelector('script, img')).toBeNull();
		expect(container.textContent).toBe('<script>alert(1)</script><img src=x onerror=1>');
	});

	it('ignores a mark it does not know, and shows the fallback when there are no runs', () => {
		const { container } = render(<TitleRuns runs={[{ t: 'x', m: ['strong', 'onclick'] }]} />);
		expect(container.innerHTML).toBe('<span data-slot="title-runs">x</span>');
		expect(render(<TitleRuns runs={[]} fallback="Slide 3" />).container.textContent).toBe('Slide 3');
		expect(render(<TitleRuns runs={null} fallback="Slide 4" />).container.textContent).toBe('Slide 4');
	});

	it('says whether a title has anything to style', () => {
		expect(hasMarks([{ t: 'plain' }])).toBe(false);
		expect(hasMarks([{ t: 'a' }, { t: 'b', m: ['em'] }])).toBe(true);
		expect(hasMarks(null)).toBe(false);
	});
});

// THE GATE for the runs' surfaces: runs reach the page only through TitleRuns, as text. A markup sink in the component
// or in any surface that draws runs would make a title an injection path, so the files are scanned for one.
describe('the surfaces that draw title runs hold no markup sink', () => {
	const files = ['ui/title-runs.tsx', 'studio/SlideRail.tsx', 'studio/PresentRail.tsx', 'studio/MotionTargets.tsx', 'studio/ChangeCard.tsx'];
	const SINK = /\.innerHTML\s*\+?=(?!=)|\.outerHTML\s*\+?=(?!=)|insertAdjacentHTML|dangerouslySetInnerHTML|set:html|createContextualFragment|document\.write/;
	for (const f of files) {
		it(`${f} sets no HTML from a string`, () => {
			const src = readFileSync(join(__dirname, '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
			expect(src).not.toMatch(SINK);
			if (f !== 'ui/title-runs.tsx') expect(src).toMatch(/TitleRuns/);
		});
	}
	it('the scan finds a sink when one is there (its failing arm)', () => {
		expect('el.innerHTML = title').toMatch(SINK);
		expect('<span dangerouslySetInnerHTML={{ __html: t }} />').toMatch(SINK);
	});
});
