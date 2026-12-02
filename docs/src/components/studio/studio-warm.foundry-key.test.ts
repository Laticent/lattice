// The view was renamed Fabricate → Foundry (2026-12-02). A browser that opened it under the old name saved
// `lattice-studio-fabricate-used`; it must still count as having opened Foundry, and the value moves to the new key.
import { describe, expect, it } from 'vitest';
import { FOUNDRY_USED_KEY } from './studio-panels';
import { LEGACY_FOUNDRY_USED_KEY, readFoundryUsed } from './studio-warm';

function store(init: Record<string, string>) {
	const m = new Map(Object.entries(init));
	return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('readFoundryUsed', () => {
	it('reads a value saved under the old Fabricate key and moves it to the Foundry key', () => {
		const s = store({ [LEGACY_FOUNDRY_USED_KEY]: '1' });
		expect(LEGACY_FOUNDRY_USED_KEY).toBe('lattice-studio-fabricate-used');
		expect(readFoundryUsed(s, FOUNDRY_USED_KEY)).toBe(true);
		expect(s.m.get(FOUNDRY_USED_KEY)).toBe('1');
		expect(s.m.has(LEGACY_FOUNDRY_USED_KEY)).toBe(false);
	});
	it('reads the new key', () => {
		expect(readFoundryUsed(store({ [FOUNDRY_USED_KEY]: '1' }), FOUNDRY_USED_KEY)).toBe(true);
	});
	it('is false when neither key is set, and writes nothing', () => {
		const s = store({});
		expect(readFoundryUsed(s, FOUNDRY_USED_KEY)).toBe(false);
		expect(s.m.size).toBe(0);
	});
});

describe('readFoundryUsed with full storage', () => {
	it('still reads the old key when the move cannot be written', () => {
		const s = store({ [LEGACY_FOUNDRY_USED_KEY]: '1' });
		s.setItem = () => {
			throw new Error('QuotaExceededError');
		};
		expect(readFoundryUsed(s, FOUNDRY_USED_KEY)).toBe(true);
		expect(s.m.get(LEGACY_FOUNDRY_USED_KEY)).toBe('1');
	});
});
