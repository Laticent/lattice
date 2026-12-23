import { describe, expect, it } from 'vitest';
import { deckTypography, TYPOGRAPHY_OPTIONS, withTypography } from './typography';

const deck = (fm: string) => `---\npalette: indaco\n${fm}---\n\n# Hi\n`;

describe('Studio typography control', () => {
	it('lists the four curated sets from the engine, classic first', () => {
		expect(TYPOGRAPHY_OPTIONS.map((o) => o.value)).toEqual(['classic', 'editorial', 'condensed', 'festival']);
		expect(TYPOGRAPHY_OPTIONS[1].faces).toBe('Newsreader + Inter');
	});

	it('reads the deck set, falling back to the theme and then to classic', () => {
		expect(deckTypography(deck(''))).toBe('classic');
		expect(deckTypography(deck('theme: editorial\n'))).toBe('editorial');
		expect(deckTypography(deck('theme: brand\ntypography: festival\n'))).toBe('festival');
		expect(deckTypography(deck('typography: nonsense\n'))).toBe('classic');
	});

	it('writes the key, and drops it when it restates the theme', () => {
		expect(withTypography(deck(''), 'condensed')).toContain('typography: condensed');
		expect(withTypography(deck('theme: editorial\ntypography: condensed\n'), 'editorial')).not.toContain('typography:');
		expect(withTypography(deck('typography: condensed\n'), 'classic')).not.toContain('typography:');
	});
});
