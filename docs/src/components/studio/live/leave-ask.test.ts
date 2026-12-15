import { describe, expect, it, vi } from 'vitest';
import { afterLeaveAsk } from './leave-ask';

describe('afterLeaveAsk', () => {
	it('runs at once when nothing is asked', async () => {
		const run = vi.fn(() => 'deck-1');
		await expect(afterLeaveAsk(() => true, run)).resolves.toBe('deck-1');
		expect(run).toHaveBeenCalledTimes(1);
	});
	it('waits for the answer: nothing settles while the question is up, then yes runs it', async () => {
		let yes: () => void = () => {};
		const run = vi.fn(() => 'deck-2');
		let settled = false;
		const p = afterLeaveAsk((retry) => {
			yes = retry;
			return false;
		}, run).then((v) => {
			settled = true;
			return v;
		});
		await Promise.resolve();
		expect(settled).toBe(false);
		expect(run).not.toHaveBeenCalled();
		yes();
		await expect(p).resolves.toBe('deck-2');
		expect(run).toHaveBeenCalledTimes(1);
	});
	it('no settles null and runs nothing', async () => {
		const run = vi.fn(() => 'deck-3');
		await expect(afterLeaveAsk((_retry, cancel) => (cancel(), false), run)).resolves.toBeNull();
		expect(run).not.toHaveBeenCalled();
	});
});
