import { describe, expect, it, vi } from 'vitest';
import { buildDeckIndex } from '@/lib/deck-outline';
import { frontMatterBlock } from '../../lib/front-matter';
import { DECKS, deckSource } from './decks';

// The shipped table is read at run time: a count Lente does not give (here 99, where Lente says 6) is the one the chip,
// the switcher and the caption name. Today every shipped count equals Lente's, so only a table that differs proves the
// lookup (checker, 2026-12-22).
vi.mock('./builtin-pages.json', async () => {
	const { DECKS: decks, deckSource: src } = await import('./decks');
	// The store's fingerprint (studio-store `fnv`, tools/build-builtin-pages.mjs `fnv`).
	const text = src(decks[0]);
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return { default: { [`${text.length}:${(h >>> 0).toString(36)}`]: 99 } };
});

describe('the shipped built-in counts', () => {
	it('name a built-in deck by the count the PDF render measured, not by Lente', async () => {
		const { deckMetaFor, deckPages } = await import('./studio-store');
		const src = deckSource(DECKS[0]);
		expect(deckPages(buildDeckIndex(src), frontMatterBlock(src))).toBe(99);
		expect(deckMetaFor(DECKS[0].id)).toBe('99 pages');
		const { builtinDeckCaptions } = await import('./deck-captions');
		expect(builtinDeckCaptions()[DECKS[0].id]).toMatch(/· 99 pages$/);
	});
});
