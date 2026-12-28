import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chunkLoadMessage } from '@/lib/chunk-load';

const notify = vi.fn();
vi.mock('@/lib/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));

import { useSlideMap } from './use-slide-map';

const KEY = 'feybon-studio-map';
const didNotLoad = new TypeError('Failed to fetch dynamically imported module: https://x/_astro/StudioMap.js');

beforeEach(() => {
	localStorage.clear();
	notify.mockReset();
});

describe('useSlideMap', () => {
	it('reopens a map left open, and keeps it mounted once closed', () => {
		localStorage.setItem(KEY, '1');
		const { result } = renderHook(() => useSlideMap());
		expect(result.current).toMatchObject({ on: true, mounted: true, showing: false });
		act(() => result.current.onReady());
		expect(result.current.showing).toBe(true);
		act(() => result.current.toggle());
		expect(result.current).toMatchObject({ on: false, mounted: true, showing: false });
		expect(localStorage.getItem(KEY)).toBe('0');
	});

	it('closes and unmounts a map that failed, says why, and does not remember it as open', () => {
		localStorage.setItem(KEY, '1');
		const { result } = renderHook(() => useSlideMap());
		act(() => result.current.onFailed(didNotLoad));
		expect(result.current).toMatchObject({ on: false, mounted: false, showing: false });
		expect(localStorage.getItem(KEY)).toBe('0');
		expect(notify).toHaveBeenCalledOnce();
		expect(notify).toHaveBeenCalledWith("The slide map couldn't open.", { tone: 'error', description: chunkLoadMessage() });
	});

	it('mounts the map again when asked after a failure', () => {
		const { result } = renderHook(() => useSlideMap());
		act(() => result.current.toggle());
		act(() => result.current.onFailed(new Error('boom')));
		expect(notify.mock.calls[0][1].description).toBe('It hit an unexpected error. Your work is safe.');
		act(() => result.current.toggle());
		expect(result.current).toMatchObject({ on: true, mounted: true });
	});
});
