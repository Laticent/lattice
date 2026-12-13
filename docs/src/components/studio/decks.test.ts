// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DECKS, deckFilename, deckSource } from './decks';

describe('deckFilename (fuzz)', () => {
	it('always yields a safe, non-empty `.md` slug — for ANY title', () => {
		fc.assert(
			fc.property(fc.string(), (title) => {
				const f = deckFilename(title);
				expect(f.endsWith('.md')).toBe(true);
				expect(f).toBe(f.toLowerCase());
				expect(f).not.toMatch(/\s/);
				// The stem (before .md) is never empty and has no leading/trailing dash.
				const stem = f.slice(0, -3);
				expect(stem.length).toBeGreaterThan(0);
				expect(stem.startsWith('-')).toBe(false);
				expect(stem.endsWith('-')).toBe(false);
			}),
		);
	});

	it('slugifies real titles and falls back for empty input', () => {
		expect(deckFilename('Q3 Board Review')).toBe('q3-board-review.md');
		expect(deckFilename('   ')).toBe('deck.md');
		expect(deckFilename('!!!')).toBe('deck.md');
	});
});

describe('deckSource', () => {
	it('joins every shipped demo deck with fence separators and stays parseable', () => {
		for (const d of DECKS) {
			// A deck may open with a front-matter block; its two fences are not slide separators.
			const src = deckSource(d).replace(/^---\n[\s\S]*?\n---\n/, '');
			expect(src.split(/\n-{3,}\n/).length).toBe(d.slides.length);
		}
	});
});

describe('the getting-started deck', () => {
	it('is examples/getting-started.md, with its screenshots at the path the site serves them from', async () => {
		const { readFileSync } = await import('node:fs');
		const { resolve } = await import('node:path');
		const example = readFileSync(resolve(__dirname, '../../../../examples/getting-started.md'), 'utf8')
			.trimEnd()
			.replaceAll('media/getting-started/', '/studio-samples/getting-started/');
		const deck = DECKS.find((d) => d.id === 'getting-started');
		expect(deck, 'the Studio ships the getting-started deck').toBeTruthy();
		expect(deckSource(deck as (typeof DECKS)[number])).toBe(example);
	});
});
