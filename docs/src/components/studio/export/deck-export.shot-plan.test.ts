import { describe, expect, it } from 'vitest';
import { shotPlan } from './deck-export.js';

describe('shotPlan', () => {
	it('takes every shortcut, except in WebKit, which keeps more memory after an export with any of them', () => {
		expect(shotPlan(false)).toEqual({ ownRules: true, sharedShot: true, freeEarly: true });
		expect(shotPlan(true)).toEqual({ ownRules: false, sharedShot: false, freeEarly: false });
	});
});
