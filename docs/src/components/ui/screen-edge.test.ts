import { renderHook } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSideInsets, sideInsets, useEdgePadding } from '@/components/ui/screen-edge';

/** jsdom knows no `env()` and has no ResizeObserver: answer the probe's two sides with the strips of the phone being played. */
let strips = { left: 0, right: 0 };
let told: (() => void) | null = null;
const turn = (left: number, right: number) => {
	strips = { left, right };
	act(() => told?.());
};

describe('useEdgePadding', () => {
	beforeEach(() => {
		strips = { left: 0, right: 0 };
		resetSideInsets();
		vi.stubGlobal('ResizeObserver', class { constructor(tell: () => void) { told = tell; } observe() {} disconnect() { told = null; } });
		vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ width: `${strips.left}px`, height: `${strips.right}px` }) as CSSStyleDeclaration);
	});
	afterEach(() => {
		resetSideInsets();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("hands back the caller's own padding where the screen has no strip", () => {
		const own = { left: 4 };
		expect(renderHook(() => useEdgePadding(own)).result.current).toBe(own);
		expect(renderHook(() => useEdgePadding(undefined)).result.current).toBeUndefined();
	});
	it('takes the larger of the two at each side, and leaves top and bottom alone', () => {
		strips = { left: 62, right: 20 };
		expect(renderHook(() => useEdgePadding(undefined)).result.current).toEqual({ left: 62, right: 20 });
		expect(renderHook(() => useEdgePadding(30)).result.current).toEqual({ top: 30, bottom: 30, left: 62, right: 30 });
	});
	it('follows the phone as it turns', () => {
		const { result } = renderHook(() => useEdgePadding(8));
		expect(result.current).toBe(8);
		turn(62, 62);
		expect(result.current).toEqual({ top: 8, bottom: 8, left: 62, right: 62 });
		turn(0, 0);
		expect(result.current).toBe(8);
	});
	it('measures once, not on every read, with one probe for the page', () => {
		const before = document.documentElement.childElementCount;
		sideInsets();
		sideInsets();
		expect(window.getComputedStyle).toHaveBeenCalledTimes(1);
		expect(document.documentElement.childElementCount).toBe(before + 1);
	});
});
