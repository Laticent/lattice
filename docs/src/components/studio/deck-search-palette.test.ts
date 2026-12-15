import { describe, expect, it, vi } from 'vitest';
import { deckHitsFor } from './deck-search-palette';

const client = (hits: { id: string; terms: string[] }[]) => ({
	studioDeckSearch: () => ({ search: async () => hits }),
	matchLine: (text: string, terms: readonly string[]) => (terms.some((t) => text.includes(t)) ? text : null),
});

describe('deckHitsFor', () => {
	it('answers each hit with the line that matched, and null for a deck it cannot read', async () => {
		const texts: Record<string, string> = { a: 'florida wind' };
		const hits = await deckHitsFor('florida', Promise.resolve(), async () => client([{ id: 'a', terms: ['florida'] }, { id: 'gone', terms: ['florida'] }]), (id) => texts[id] ?? null);
		expect(hits).toEqual([
			{ id: 'a', line: 'florida wind' },
			{ id: 'gone', line: null },
		]);
	});

	it('answers no hits, and never rejects, when the client chunk fails to load (a stale tab after a deploy)', async () => {
		const unhandled = vi.fn();
		process.on('unhandledRejection', unhandled);
		const hits = await deckHitsFor('florida', Promise.resolve(), () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')), () => null);
		process.off('unhandledRejection', unhandled);
		expect(hits).toEqual([]);
		expect(unhandled).not.toHaveBeenCalled();
	});

	it('answers no hits when the search itself fails', async () => {
		const broken = { ...client([]), studioDeckSearch: () => ({ search: () => Promise.reject(new Error('worker gone')) }) };
		await expect(deckHitsFor('x y', Promise.resolve(), async () => broken, () => null)).resolves.toEqual([]);
	});
});
