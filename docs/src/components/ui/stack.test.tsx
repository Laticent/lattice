import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Stack } from './stack';

describe('Stack', () => {
	it('is a flex column spaced by gap, never by margin', () => {
		const { container } = render(<Stack gap="3"><p>a</p><p>b</p></Stack>);
		const el = container.firstElementChild as HTMLElement;
		expect(el.className).toMatch(/\bflex\b/);
		expect(el.className).toMatch(/\bflex-col\b/);
		expect(el.className).toMatch(/\bgap-3\b/);
		expect(el.className).not.toMatch(/space-y|\bm[ty]?-/);
	});

	it('renders as the element asked for, and passes props through', () => {
		const { container } = render(<Stack as="section" aria-label="Group">x</Stack>);
		const el = container.firstElementChild as HTMLElement;
		expect(el.tagName).toBe('SECTION');
		expect(el.getAttribute('aria-label')).toBe('Group');
		expect(el.className).toMatch(/\bgap-2\b/);
	});
});
