import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as back from '@/lib/overlay-back';
import * as screen from '@/lib/use-breakpoint';
import { SCREEN_CHANGED, useTourHolds } from './use-tour-holds';

const controls = () => ({ active: true, stop: vi.fn(), pause: vi.fn(), resume: vi.fn() });

describe('useTourHolds', () => {
	beforeEach(() => back.__resetOverlayBack());
	afterEach(() => vi.restoreAllMocks());

	it('holds the tour while the Studio shows the other arrangement, and lets it go on when that is over', () => {
		const run = controls();
		const { rerender } = renderHook(({ mobile }) => useTourHolds(run, mobile), { initialProps: { mobile: true } });
		expect(run.pause).not.toHaveBeenCalled();
		rerender({ mobile: false });
		expect(run.pause).toHaveBeenCalledWith({ note: SCREEN_CHANGED, hold: true });
		run.resume.mockClear();
		rerender({ mobile: true });
		expect(run.resume).toHaveBeenCalledTimes(1);
	});

	it('holds it on a phone turned sideways, which is still the phone layout but shows only the slide', () => {
		const run = controls();
		const turned = vi.spyOn(screen, 'useLandscapePhone').mockReturnValue(false);
		const { rerender } = renderHook(() => useTourHolds(run, true));
		turned.mockReturnValue(true);
		rerender();
		expect(run.pause).toHaveBeenCalledWith({ note: SCREEN_CHANGED, hold: true });
		run.resume.mockClear();
		turned.mockReturnValue(false);
		rerender();
		expect(run.resume).toHaveBeenCalledTimes(1);
	});

	it('one started on a phone held sideways goes on when it is turned upright, and waits when it is turned back', () => {
		const run = controls();
		const turned = vi.spyOn(screen, 'useLandscapePhone').mockReturnValue(true);
		const { rerender } = renderHook(() => useTourHolds(run, true));
		turned.mockReturnValue(false);
		rerender();
		expect(run.pause).not.toHaveBeenCalled();
		turned.mockReturnValue(true);
		rerender();
		expect(run.pause).toHaveBeenCalledWith({ note: SCREEN_CHANGED, hold: true });
	});

	it('the next tour starts from the arrangement it starts in', () => {
		const run = controls();
		const { rerender } = renderHook(({ active, mobile }) => useTourHolds({ ...run, active }, mobile), { initialProps: { active: true, mobile: true } });
		rerender({ active: false, mobile: true });
		rerender({ active: false, mobile: false });
		rerender({ active: true, mobile: false });
		expect(run.pause).not.toHaveBeenCalled();
	});

	it('takes Back only where the device has a Back gesture', async () => {
		const push = vi.spyOn(window.history, 'pushState');
		const settle = () => new Promise<void>((r) => queueMicrotask(r));
		const has = vi.spyOn(window, 'matchMedia');
		has.mockReturnValue({ matches: false, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList);
		renderHook(() => useTourHolds(controls(), false)).unmount();
		await settle();
		expect(push).not.toHaveBeenCalled();
		has.mockReturnValue({ matches: true, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList);
		renderHook(() => useTourHolds(controls(), false));
		await settle();
		expect(push).toHaveBeenCalledTimes(1);
	});
});
