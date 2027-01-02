// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { whenTypingSettles } from './typing-settles';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] }));
afterEach(() => void vi.useRealTimers());

const letter = (lateBy = 0) => {
	const e = new Event('keydown');
	Object.defineProperty(e, 'timeStamp', { value: performance.now() - lateBy });
	window.dispatchEvent(e);
};

it('waits through typing, and calls once when it has been quiet', () => {
	const then = vi.fn();
	whenTypingSettles(then);
	for (let i = 0; i < 10; i++) {
		letter();
		vi.advanceTimersByTime(300);
	}
	expect(then).not.toHaveBeenCalled();
	vi.advanceTimersByTime(300);
	expect(then).toHaveBeenCalledTimes(1);
	letter();
	vi.advanceTimersByTime(5000);
	expect(then).toHaveBeenCalledTimes(1);
});

it('waits longer when letters reach the page late', () => {
	const then = vi.fn();
	whenTypingSettles(then);
	letter(500);
	vi.advanceTimersByTime(1500);
	expect(then).not.toHaveBeenCalled();
	vi.advanceTimersByTime(500);
	expect(then).toHaveBeenCalledTimes(1);
});

it('never calls once it was stopped', () => {
	const then = vi.fn();
	whenTypingSettles(then)();
	vi.advanceTimersByTime(5000);
	expect(then).not.toHaveBeenCalled();
});
