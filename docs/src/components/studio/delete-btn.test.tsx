import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISARM_MS, useDisarmAfter } from './delete-btn';

// One disarm timer for every armed two-tap control (DeleteBtn, Foundry's close X and Fields toggle).
function Probe({ armed, disarm }: { armed: boolean; disarm: () => void }) {
	useDisarmAfter(armed, disarm);
	return null;
}

afterEach(() => vi.useRealTimers());

describe('useDisarmAfter', () => {
	it('disarms after DISARM_MS (3 s), not before', () => {
		vi.useFakeTimers();
		const disarm = vi.fn();
		render(<Probe armed disarm={disarm} />);
		act(() => vi.advanceTimersByTime(DISARM_MS - 1));
		expect(disarm).not.toHaveBeenCalled();
		act(() => vi.advanceTimersByTime(1));
		expect(disarm).toHaveBeenCalledTimes(1);
		expect(DISARM_MS).toBe(3000);
	});

	it('does nothing while not armed, and a disarm before the 3 s cancels the timer', () => {
		vi.useFakeTimers();
		const disarm = vi.fn();
		const { rerender } = render(<Probe armed={false} disarm={disarm} />);
		act(() => vi.advanceTimersByTime(10_000));
		expect(disarm).not.toHaveBeenCalled();
		rerender(<Probe armed disarm={disarm} />);
		act(() => vi.advanceTimersByTime(1000));
		rerender(<Probe armed={false} disarm={disarm} />);
		act(() => vi.advanceTimersByTime(10_000));
		expect(disarm).not.toHaveBeenCalled();
	});
});
