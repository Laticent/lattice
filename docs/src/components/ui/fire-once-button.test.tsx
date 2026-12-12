import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FireOnceButton } from './fire-once-button';

// A fix button fires once (fire-once-button.tsx). The ref check holds two clicks that land before React re-renders.
describe('FireOnceButton', () => {
	it('runs on the first click only and is disabled from it', () => {
		const run = vi.fn();
		render(<FireOnceButton onClick={run}>Apply</FireOnceButton>);
		const b = screen.getByRole('button', { name: 'Apply' });
		// Both clicks inside one act: React has not re-rendered between them, so the button is not disabled yet and only the
		// ref can stop the second one.
		act(() => {
			b.click();
			b.click();
		});
		expect(run).toHaveBeenCalledTimes(1);
		expect(b).toBeDisabled();
		expect(b.getAttribute('aria-disabled')).toBe('true');
	});

	it('a new key is a fresh button', () => {
		const run = vi.fn();
		const { rerender } = render(<FireOnceButton key="a" onClick={run}>Fix all</FireOnceButton>);
		fireEvent.click(screen.getByRole('button', { name: 'Fix all' }));
		rerender(<FireOnceButton key="b" onClick={run}>Fix all</FireOnceButton>);
		const b = screen.getByRole('button', { name: 'Fix all' });
		expect(b).not.toBeDisabled();
		fireEvent.click(b);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('rearm="settled": usable again once the work settles, and a click meanwhile does nothing', async () => {
		let done!: () => void;
		const run = vi.fn(() => new Promise<void>((r) => (done = r)));
		render(<FireOnceButton rearm="settled" onClick={run}>Draft all</FireOnceButton>);
		const b = screen.getByRole('button', { name: 'Draft all' });
		fireEvent.click(b);
		fireEvent.click(b);
		expect(run).toHaveBeenCalledTimes(1);
		expect(b).toBeDisabled();
		await act(async () => done());
		expect(b).not.toBeDisabled();
		fireEvent.click(b);
		expect(run).toHaveBeenCalledTimes(2);
	});
});
