import { describe, expect, it } from 'vitest';
import { stepMove } from '../../../../../lib/core/present-transport.mjs';
import { stepFrom } from './step-from';

describe('stepFrom', () => {
	it('starts from the step last asked for, not the one the frame last reported', () => {
		// The frame painted step 1 and has not reported it yet (the walk still says 0).
		expect(stepFrom(1, { count: 2, at: 0 })).toBe(1);
		expect(stepMove('build', 2, stepFrom(1, { count: 2, at: 0 }), 'next')).toBe(2);
	});

	it('clamps an asked step to the walk, as the frame clamps what it paints', () => {
		// A Live follow asked a two-step build for step 4: the frame shows 2, so one back press shows 1.
		expect(stepFrom(4, { count: 2, at: 2 })).toBe(2);
		expect(stepMove('build', 2, stepFrom(4, { count: 2, at: 2 }), 'prev')).toBe(1);
		expect(stepFrom(-1, { count: 2, at: 0 })).toBe(0);
	});

	it('answers with the report for an entry or rest, which is not a step yet', () => {
		expect(stepFrom({ enter: 'prev' }, { count: 2, at: 2 })).toBe(2);
		expect(stepFrom(null, { count: 3, at: null })).toBe(null);
	});
});
