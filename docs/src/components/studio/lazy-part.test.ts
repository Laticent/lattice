import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement, Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notices } from '@/test/notices';
import { clearPendingSave, setPendingSave } from './download-pending.js';
import { keepStudioUp, lazyPart, loadPart } from './lazy-part';

const missing = () => new TypeError('Failed to fetch dynamically imported module: https://feybon.studio/_astro/Foundry.x.js');

describe('lazyPart', () => {
	afterEach(() => {
		for (const why of ['live', 'export'] as const) keepStudioUp(why, false);
		vi.restoreAllMocks();
	});
	const draw = async (Part: React.ComponentType, shown = true) => act(async () => void render(createElement(Suspense, { fallback: 'placeholder' }, shown ? createElement(Part) : 'deck')));

	it('a part that failed after one session does not end the next one', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const load = vi.fn<() => Promise<{ default: React.ComponentType }>>().mockRejectedValue(missing());
		const Part = lazyPart(load);
		keepStudioUp('live', true);
		await draw(Part);
		expect(screen.getByText('placeholder')).toBeInTheDocument();
		cleanup();
		// The author goes back to the deck, and the session ends: the part fails where nobody sees it.
		await act(async () => keepStudioUp('live', false));
		await act(async () => keepStudioUp('live', true));
		await draw(Part);
		expect(screen.getByText('placeholder')).toBeInTheDocument();
		load.mockResolvedValue({ default: () => createElement('p', null, 'the part') });
		await act(async () => keepStudioUp('live', false));
		expect(screen.getByText('the part')).toBeInTheDocument();
	});

	it('fails on the screen, once nothing keeps the Studio up', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await expect(draw(lazyPart(() => Promise.reject(missing())))).rejects.toThrow(/dynamically imported/);
	});
});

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

	it('says once that a part is missing, and never over a talk', async () => {
		keepStudioUp('presenting', true);
		const load = vi.fn().mockRejectedValue(missing());
		void loadPart(load).catch(() => {});
		await vi.advanceTimersByTimeAsync(15_000);
		expect(notices()).toHaveLength(0);
		keepStudioUp('live', true);
		keepStudioUp('presenting', false);
		await vi.advanceTimersByTimeAsync(40_000);
		expect(notices().map((n) => n.message)).toEqual([expect.stringContaining("didn't load")]);
	});

	it('waits for an exported file whose Save was not pressed yet', async () => {
		setPendingSave('toast');
		const failed = vi.fn();
		void loadPart(() => Promise.reject(missing())).catch(failed);
		await vi.advanceTimersByTimeAsync(15_000);
		expect(failed).not.toHaveBeenCalled();
		clearPendingSave();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(failed).toHaveBeenCalledOnce();
		// The notice lapsed without a press: nothing waits for it any more.
		setPendingSave('toast');
		void loadPart(() => Promise.reject(missing())).catch(failed);
		await vi.advanceTimersByTimeAsync(45_000);
		expect(failed).toHaveBeenCalledTimes(2);
		clearPendingSave();
	});

	it('does not hide a part that loaded and then broke', async () => {
		keepStudioUp('live', true);
		await expect(loadPart(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
	});
});
