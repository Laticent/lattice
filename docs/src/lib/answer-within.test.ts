// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerWithin } from './answer-within';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const late = () => new Error('silent');

describe('answerWithin', () => {
	it('hands back what the work answers, and its own error, and leaves no clock running', async () => {
		await expect(answerWithin(Promise.resolve(7), 3, late)).resolves.toBe(7);
		await expect(answerWithin(Promise.reject(new Error('broken')), 3, late)).rejects.toThrow('broken');
		expect(vi.getTimerCount()).toBe(0);
	});
	it('gives up on work that never answers, and not a second early', async () => {
		const got = vi.fn();
		answerWithin(new Promise(() => {}), 3, late).catch(got);
		await vi.advanceTimersByTimeAsync(2999);
		expect(got).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(got).toHaveBeenCalledWith(new Error('silent'));
		expect(vi.getTimerCount()).toBe(0);
	});
	it('counts again from each step that finishes', async () => {
		let moved = () => {};
		const got = vi.fn();
		const work = (m: () => void) => {
			moved = m;
			return new Promise(() => {});
		};
		answerWithin(work, 3, late).catch(got);
		for (let i = 0; i < 5; i++) {
			await vi.advanceTimersByTimeAsync(2000);
			moved();
		}
		expect(got).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(3000);
		expect(got).toHaveBeenCalled();
	});
	it('does not count the time a laptop slept', async () => {
		const got = vi.fn();
		answerWithin(new Promise(() => {}), 3, late).catch(got);
		await vi.advanceTimersByTimeAsync(1000);
		vi.setSystemTime(Date.now() + 3_600_000);
		await vi.advanceTimersByTimeAsync(1000);
		expect(got).not.toHaveBeenCalled();
	});
});
