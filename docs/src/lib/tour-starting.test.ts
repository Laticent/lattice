import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHOW_AFTER_MS, showStarting } from './tour-starting';

const sign = () => document.querySelector('.tour-starting');

describe('showStarting', () => {
	let end = () => {};
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => {
		end();
		vi.useRealTimers();
	});

	it('says so until it is told the tour is here', () => {
		end = showStarting('tour', () => {});
		vi.advanceTimersByTime(SHOW_AFTER_MS);
		expect(sign()?.querySelector('[role="status"]')?.textContent).toBe('Starting the tour…');
		end();
		expect(sign()).toBeNull();
	});

	it('does not flash when everything is already loaded', () => {
		end = showStarting('tour', () => {});
		end();
		vi.advanceTimersByTime(1000);
		expect(sign()).toBeNull();
	});

	it.each([
		['Stop', () => sign()?.querySelector('button')?.click()],
		['Escape', () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
	])('%s stops the start, once, and takes it away', (_, press) => {
		const onStop = vi.fn();
		end = showStarting('lesson', onStop);
		vi.advanceTimersByTime(SHOW_AFTER_MS);
		press();
		press();
		end();
		expect(onStop).toHaveBeenCalledTimes(1);
		expect(sign()).toBeNull();
	});

	it('a second start calls the first one off and takes its sign, and the first one ending late leaves it there', () => {
		const offFirst = vi.fn();
		const offSecond = vi.fn();
		const first = showStarting('tour', offFirst);
		vi.advanceTimersByTime(SHOW_AFTER_MS);
		end = showStarting('lesson', offSecond);
		expect([offFirst.mock.calls.length, offSecond.mock.calls.length]).toEqual([1, 0]);
		vi.advanceTimersByTime(SHOW_AFTER_MS);
		first();
		expect(document.querySelectorAll('.tour-starting')).toHaveLength(1);
		expect(sign()?.textContent).toContain('lesson');
	});
});
