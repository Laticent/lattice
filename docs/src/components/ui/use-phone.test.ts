import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PHONE_QUERY, usePhone } from './use-phone';

// ui-kit inbox round 1, fix 8: every app needs the kit's one breakpoint in React. Below 768px is a phone, matching
// Tailwind's `md:` (768px and up).
const real = window.matchMedia;
function fakeWidth(width: number) {
	const listeners = new Set<() => void>();
	const mq = (q: string) => ({
		media: q,
		get matches() {
			const max = /max-width:\s*(\d+)px/.exec(q);
			return max ? width <= Number(max[1]) : false;
		},
		addEventListener: (_: string, fn: () => void) => listeners.add(fn),
		removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
	});
	window.matchMedia = mq as unknown as typeof window.matchMedia;
	return { resize(w: number) { width = w; for (const fn of listeners) fn(); } };
}
afterEach(() => { window.matchMedia = real; });

describe('usePhone', () => {
	it('is true at 767px and false at 768px, the md: breakpoint', () => {
		expect(PHONE_QUERY).toBe('(max-width: 767px)');
		fakeWidth(767);
		expect(renderHook(() => usePhone()).result.current).toBe(true);
		fakeWidth(768);
		expect(renderHook(() => usePhone()).result.current).toBe(false);
	});

	it('follows the window as it resizes', () => {
		const screen = fakeWidth(1024);
		const { result } = renderHook(() => usePhone());
		expect(result.current).toBe(false);
		act(() => screen.resize(390));
		expect(result.current).toBe(true);
	});
});
