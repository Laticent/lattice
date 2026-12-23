import { fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PillTabs } from './pill-tabs';
import { Tip, TooltipProvider } from './tooltip';

const TABS = [
	{ value: 'a', label: 'Alpha' },
	{ value: 'b', label: 'Beta' },
	{ value: 'c', label: 'Gamma' },
];

describe('PillTabs', () => {
	// ui-kit slice 4: a pill's height followed the host page's line height (32.75px with Preflight against 29px without).
	// jsdom applies no Tailwind, so the class is pinned; it must survive tailwind-merge after the font size, dense or not.
	for (const dense of [false, true]) {
		it(`states its own line height (${dense ? 'dense' : 'regular'})`, () => {
			render(<PillTabs tabs={TABS} value="a" onValueChange={() => {}} ariaLabel="Sections" dense={dense} />);
			for (const tab of screen.getAllByRole('tab')) expect(tab.className).toContain('leading-[1.6]');
		});
	}

	it('renders a tablist of the given tabs and marks the active one', () => {
		render(<PillTabs tabs={TABS} value="b" onValueChange={() => {}} ariaLabel="Sections" />);
		expect(screen.getByRole('tablist', { name: 'Sections' })).toBeTruthy();
		expect(screen.getAllByRole('tab')).toHaveLength(3);
		expect(screen.getByRole('tab', { name: 'Beta' }).getAttribute('aria-selected')).toBe('true');
		expect(screen.getByRole('tab', { name: 'Alpha' }).getAttribute('aria-selected')).toBe('false');
	});

	it('reports the clicked tab value', () => {
		const onValueChange = vi.fn();
		render(<PillTabs tabs={TABS} value="a" onValueChange={onValueChange} ariaLabel="Sections" />);
		fireEvent.click(screen.getByRole('tab', { name: 'Gamma' }));
		expect(onValueChange).toHaveBeenCalledWith('c');
	});

	it('renders only the tabs it is given (dynamic filtering is the caller’s job)', () => {
		render(<PillTabs tabs={TABS.slice(0, 1)} value="a" onValueChange={() => {}} ariaLabel="Sections" />);
		expect(screen.getAllByRole('tab')).toHaveLength(1);
		expect(screen.queryByRole('tab', { name: 'Beta' })).toBeNull();
	});

	it('uses roving tabindex — only the active tab is in the Tab order', () => {
		render(<PillTabs tabs={TABS} value="b" onValueChange={() => {}} ariaLabel="Sections" />);
		expect(screen.getByRole('tab', { name: 'Beta' }).getAttribute('tabindex')).toBe('0');
		expect(screen.getByRole('tab', { name: 'Alpha' }).getAttribute('tabindex')).toBe('-1');
		expect(screen.getByRole('tab', { name: 'Gamma' }).getAttribute('tabindex')).toBe('-1');
	});

	it('Arrow keys move + activate the selection (wrapping); Home/End jump to the ends', () => {
		// Controlled harness so the active value updates between key presses (required
		// for wrapping to be exercised across successive Arrow keys).
		function Harness() {
			const [v, setV] = React.useState('b');
			return <PillTabs tabs={TABS} value={v} onValueChange={setV} ariaLabel="Sections" />;
		}
		render(<Harness />);
		const tablist = screen.getByRole('tablist', { name: 'Sections' });
		const selected = () => screen.getByRole('tab', { selected: true }).textContent;
		fireEvent.keyDown(tablist, { key: 'ArrowRight' }); // b → c
		expect(selected()).toBe('Gamma');
		fireEvent.keyDown(tablist, { key: 'ArrowRight' }); // c → a (wrap)
		expect(selected()).toBe('Alpha');
		fireEvent.keyDown(tablist, { key: 'ArrowLeft' }); // a → c (wrap)
		expect(selected()).toBe('Gamma');
		fireEvent.keyDown(tablist, { key: 'Home' }); // → a
		expect(selected()).toBe('Alpha');
		fireEvent.keyDown(tablist, { key: 'End' }); // → c
		expect(selected()).toBe('Gamma');
	});

	it('dense tightens the gap and padding so a narrow pane fits more pills on one row', () => {
		const { rerender } = render(<PillTabs tabs={TABS} value="a" onValueChange={() => {}} ariaLabel="Sections" />);
		expect(screen.getByRole('tablist').className).toContain('gap-1.5');
		expect(screen.getByRole('tab', { name: 'Alpha' }).className).toContain('px-3');
		rerender(<PillTabs tabs={TABS} value="a" onValueChange={() => {}} ariaLabel="Sections" dense />);
		expect(screen.getByRole('tablist').className).toContain('gap-1');
		expect(screen.getByRole('tablist').className).not.toContain('gap-1.5');
		expect(screen.getByRole('tab', { name: 'Alpha' }).className).toContain('px-2.5');
	});

	describe('iconOnly', () => {
		const ICON_TABS = [
			{ value: 'a', label: 'Alpha', icon: <svg data-testid="icon-a" aria-hidden /> },
			{ value: 'b', label: 'Beta', icon: <svg data-testid="icon-b" aria-hidden /> },
			{ value: 'c', label: 'Gamma' },
		];
		const renderIcons = (value = 'a', onValueChange = () => {}) =>
			render(
				<TooltipProvider>
					<PillTabs tabs={ICON_TABS} value={value} onValueChange={onValueChange} ariaLabel="Sections" iconOnly renderHint={(label, tab) => <Tip label={label}>{tab}</Tip>} />
				</TooltipProvider>,
			);

		it('draws only the icon, and keeps the label as the tab name', () => {
			renderIcons();
			const alpha = screen.getByRole('tab', { name: 'Alpha' });
			expect(alpha.textContent).toBe('');
			expect(alpha.querySelector('[data-testid="icon-a"]')).toBeTruthy();
			expect(alpha.getAttribute('aria-label')).toBe('Alpha');
		});

		it('keeps the label on a tab with no icon, so no tab is left without a visible name', () => {
			renderIcons();
			const gamma = screen.getByRole('tab', { name: 'Gamma' });
			expect(gamma.textContent).toBe('Gamma');
			expect(gamma.getAttribute('aria-label')).toBeNull();
		});

		it('still selects on click and moves with the arrows', () => {
			const onValueChange = vi.fn();
			renderIcons('a', onValueChange);
			fireEvent.click(screen.getByRole('tab', { name: 'Beta' }));
			expect(onValueChange).toHaveBeenLastCalledWith('b');
			fireEvent.keyDown(screen.getByRole('tablist', { name: 'Sections' }), { key: 'End' });
			expect(onValueChange).toHaveBeenLastCalledWith('c');
			expect(screen.getByRole('tab', { name: 'Alpha' }).getAttribute('tabindex')).toBe('0');
		});

		it('is off by default: a tab with an icon also shows its label', () => {
			render(<PillTabs tabs={ICON_TABS} value="a" onValueChange={() => {}} ariaLabel="Sections" />);
			expect(screen.getByRole('tab', { name: 'Alpha' }).textContent).toBe('Alpha');
		});
	});
});
