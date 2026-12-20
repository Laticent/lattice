import { describe, expect, it } from 'vitest';
import { TOAST_REACH_GAP, toastReach } from './toast-reach';

// How far the toasts reach up from the bottom of the window: what an open sheet pads its bottom by (ui/panel.tsx
// TOAST_ROOM), so no row stands under a toast.
describe('toastReach', () => {
	it('is the distance from the highest bottom toast to the bottom of the window, plus the gap', () => {
		expect(toastReach([{ left: 16, top: 772, right: 374, bottom: 828 }], 844)).toBe(72 + TOAST_REACH_GAP);
		// A stack: the highest toast sets the reach.
		expect(
			toastReach(
				[
					{ left: 1060, top: 820, right: 1416, bottom: 876 },
					{ left: 1060, top: 750, right: 1416, bottom: 806 },
				],
				900,
			),
		).toBe(150 + TOAST_REACH_GAP);
	});

	it('is 0 with no toast, and ignores a toast in the top half of the window', () => {
		expect(toastReach([], 844)).toBe(0);
		expect(toastReach([{ left: 16, top: 16, right: 374, bottom: 72 }], 844)).toBe(0);
	});

	it('rounds up, so a fractional box never leaves a row a pixel under the toast', () => {
		expect(toastReach([{ left: 0, top: 771.6, right: 390, bottom: 828 }], 844)).toBe(Math.ceil(72.4 + TOAST_REACH_GAP));
	});
});
