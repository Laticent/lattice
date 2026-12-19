import { describe, expect, it } from 'vitest';
import { hiddenFloor } from './keyboard-inset';

// The keyboard, measured on the toaster's own fixed layer (owner's iPhone check on #4328, 2026-12-19: the toast sat
// behind the keyboard with `--kb` in its offset).
describe('hiddenFloor', () => {
	it('is what the visual viewport leaves hidden at the bottom of the fixed layer', () => {
		// An 844 px layer, a 336 px keyboard, no pan.
		expect(hiddenFloor(844, 0, 508)).toBe(336);
		// The visual viewport panned down to the caret: the hidden band shrinks by the pan.
		expect(hiddenFloor(844, 200, 508)).toBe(136);
	});

	it('counts a fixed layer taller than innerHeight, which `--kb` cannot see', () => {
		// The same keyboard over a layer that reaches 50 px past an 844 px innerHeight: the toast must stand 50 px higher.
		expect(hiddenFloor(894, 0, 508)).toBe(386);
	});

	it('is 0 with the keyboard down, and never negative (rubber-banding can report a taller visual viewport)', () => {
		expect(hiddenFloor(844, 0, 844)).toBe(0);
		expect(hiddenFloor(844, 0, 860)).toBe(0);
	});
});
