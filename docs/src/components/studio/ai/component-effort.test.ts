import { beforeEach, describe, expect, it } from 'vitest';
import { readLayoutEffort, writeLayoutEffort } from './spend.js';

// The component-generation effort dial (2026-07-19-component-effort-dial.md). The
// user-facing DEFAULT is `medium` (one design self-refine out of the box); the reader
// clamps any garbage to that default, and a valid write round-trips.
describe('component effort setting', () => {
	beforeEach(() => localStorage.clear());

	it('defaults to medium when unset', () => {
		expect(readLayoutEffort()).toBe('medium');
	});

	it('round-trips a valid level and clamps an invalid one back to the default', () => {
		writeLayoutEffort('maximum');
		expect(readLayoutEffort()).toBe('maximum');
		writeLayoutEffort('high');
		expect(readLayoutEffort()).toBe('high');
		// A bogus value is ignored by the writer AND rejected by the reader → default.
		writeLayoutEffort('turbo' as unknown as 'low');
		expect(readLayoutEffort()).toBe('high'); // the writer refused it; last valid stands
		localStorage.setItem('lattice-db-component-effort', 'nonsense'); // force a bad stored value
		expect(readLayoutEffort()).toBe('medium'); // reader clamps to the default
	});
});
