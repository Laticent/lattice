import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Container } from './container';
import { Grid } from './grid';
import { Stack } from './stack';

// The kit's layout primitives space with gap and padding, never margin, and draw nothing: no
// color class, so a theme never has to know about them. These read the rendered class list.
const MARGIN = /(^|\s)-?m[trblxyse]?-|(^|\s)space-[xy]-/;
const COLOR = /(^|\s)(bg|text|border|ring|fill|stroke|outline|shadow)-(?!0\b|none\b)[a-z]/;

function el(node: React.ReactElement): HTMLElement {
	return render(node).container.firstElementChild as HTMLElement;
}

describe('Stack', () => {
	it('is a flex column spaced by gap, never by margin', () => {
		const s = el(<Stack gap="3"><p>a</p><p>b</p></Stack>);
		expect(s.className).toMatch(/\bflex\b/);
		expect(s.className).toMatch(/\bflex-col\b/);
		expect(s.className).toMatch(/\bgap-3\b/);
		expect(s.className).not.toMatch(MARGIN);
		expect(s.className).not.toMatch(COLOR);
	});

	it('renders as the element asked for, and passes props through', () => {
		const s = el(<Stack as="section" aria-label="Group">x</Stack>);
		expect(s.tagName).toBe('SECTION');
		expect(s.getAttribute('aria-label')).toBe('Group');
		expect(s.className).toMatch(/\bgap-2\b/);
	});

	it('keeps a column unaligned by default, so its children stretch', () => {
		const s = el(<Stack>x</Stack>);
		expect(s.className).not.toMatch(/\bitems-/);
		expect(s.className).not.toMatch(/\bjustify-|\bflex-wrap\b/);
	});

	it('runs a row with its children centered across, unless told otherwise', () => {
		expect(el(<Stack direction="row">x</Stack>).className).toMatch(/\bflex-row\b.*\bitems-center\b|\bitems-center\b.*\bflex-row\b/);
		const s = el(<Stack direction="row" align="baseline" justify="between" wrap gap="2.5">x</Stack>);
		expect(s.className).toMatch(/\bitems-baseline\b/);
		expect(s.className).not.toMatch(/\bitems-center\b/);
		expect(s.className).toMatch(/\bjustify-between\b/);
		expect(s.className).toMatch(/\bflex-wrap\b/);
		expect(s.className).toMatch(/\bgap-2\.5\b/);
		expect(s.className).not.toMatch(MARGIN);
	});
});

describe('Grid', () => {
	it('is a fixed count of columns, spaced by gap', () => {
		const g = el(<Grid cols={3} gap="2"><div /><div /><div /></Grid>);
		expect(g.className).toMatch(/\bgrid\b/);
		expect(g.className).toMatch(/\bgrid-cols-3\b/);
		expect(g.className).toMatch(/\bgap-2\b/);
		expect(g.className).not.toMatch(MARGIN);
		expect(g.className).not.toMatch(COLOR);
	});

	it('fits columns by a minimum width, and never overflows a narrower parent', () => {
		const g = el(<Grid min="12rem">x</Grid>);
		expect(g.className).not.toMatch(/\bgrid-cols-/);
		expect(g.style.gridTemplateColumns).toBe('repeat(auto-fit, minmax(min(12rem, 100%), 1fr))');
	});

	it('defaults to one column a gap-4 apart, and keeps a caller style', () => {
		const g = el(<Grid style={{ alignItems: 'start' }}>x</Grid>);
		expect(g.className).toMatch(/\bgrid-cols-1\b/);
		expect(g.className).toMatch(/\bgap-4\b/);
		expect(g.style.alignItems).toBe('start');
	});
});

describe('Container', () => {
	it('centers by padding, not margin, with a phone gutter and a wider one from md', () => {
		const c = el(<Container>x</Container>);
		expect(c.className).not.toMatch(MARGIN);
		expect(c.className).not.toMatch(/\bmx-auto\b/);
		expect(c.className).not.toMatch(COLOR);
		expect(c.className).toMatch(/\[--container-gutter:1rem\]/);
		expect(c.className).toMatch(/md:\[--container-gutter:1\.5rem\]/);
		expect(c.className).toMatch(/px-\[max\(var\(--container-gutter\),calc\(\(100%-var\(--container-max\)\)\/2\)\)\]/);
		expect(c.style.getPropertyValue('--container-max')).toBe('64rem');
	});

	it('takes a size and an element', () => {
		const c = el(<Container size="prose" as="main">x</Container>);
		expect(c.tagName).toBe('MAIN');
		expect(c.style.getPropertyValue('--container-max')).toBe('65ch');
	});
});
