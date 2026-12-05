import { afterEach, describe, expect, it, vi } from 'vitest';
import { timeoutSignal } from './timeout-signal';

describe('timeoutSignal', () => {
	const native = AbortSignal.timeout;
	afterEach(() => {
		AbortSignal.timeout = native;
		vi.useRealTimers();
	});

	it('aborts after the given time where the browser has AbortSignal.timeout', async () => {
		const signal = timeoutSignal(20);
		expect(signal?.aborted).toBe(false);
		await new Promise((resolve) => signal?.addEventListener('abort', resolve));
		expect(signal?.aborted).toBe(true);
	});

	// Chrome before 124 and Safari before 16: the call must not throw, and the fetch must still time out.
	it('falls back to an AbortController where AbortSignal.timeout is missing', () => {
		vi.useFakeTimers();
		// @ts-expect-error: model a browser without the API
		AbortSignal.timeout = undefined;
		const signal = timeoutSignal(10_000);
		expect(signal?.aborted).toBe(false);
		vi.advanceTimersByTime(9_999);
		expect(signal?.aborted).toBe(false);
		vi.advanceTimersByTime(1);
		expect(signal?.aborted).toBe(true);
	});
});
