import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepStudioUp, loadPart } from './lazy-part';

const missing = () => new TypeError('Failed to fetch dynamically imported module: https://feybon.studio/_astro/Foundry.x.js');

describe('loadPart', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => {
		keepStudioUp('live', false);
		vi.useRealTimers();
	});

	it('fails at once when nothing keeps the Studio up', async () => {
		const load = vi.fn().mockRejectedValue(missing());
		await expect(loadPart(load)).rejects.toThrow(/dynamically imported/);
		expect(load).toHaveBeenCalledOnce();
	});

	it('asks again while presenting or live, and delivers the part when it comes', async () => {
		keepStudioUp('live', true);
		const load = vi.fn().mockRejectedValueOnce(missing()).mockRejectedValueOnce(missing()).mockResolvedValue('part');
		const part = loadPart(load);
		await vi.advanceTimersByTimeAsync(19_000);
		expect(load).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1000);
		expect(await part).toBe('part');
	});

	it('fails once the last reason to stay up is gone', async () => {
		keepStudioUp('live', true);
		const load = vi.fn().mockRejectedValue(missing());
		const failed = vi.fn();
		keepStudioUp('export', true);
		void loadPart(load).catch(failed);
		await vi.advanceTimersByTimeAsync(25_000);
		keepStudioUp('export', false);
		await vi.advanceTimersByTimeAsync(0);
		expect(failed).not.toHaveBeenCalled();
		keepStudioUp('live', false);
		await vi.advanceTimersByTimeAsync(0);
		expect(failed).toHaveBeenCalledOnce();
	});

	it('does not hide a part that loaded and then broke', async () => {
		keepStudioUp('live', true);
		await expect(loadPart(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
	});
});
