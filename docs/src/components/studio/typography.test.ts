import { describe, expect, it } from 'vitest';
import { deckTypography, TYPOGRAPHY_OPTIONS, withTypography } from './typography';

const deck = (fm: string) => `---\npalette: indaco\n${fm}---\n\n# Hi\n`;

describe('Studio typography control', () => {
	it('lists the four curated sets from the engine, classic first', () => {
		expect(TYPOGRAPHY_OPTIONS.map((o) => o.value)).toEqual(['classic', 'editorial', 'condensed', 'festival']);
		expect(TYPOGRAPHY_OPTIONS[1].faces).toBe('Newsreader + Inter');
	});

	it('reads the deck set, falling back to the preset and then to classic', () => {
		expect(deckTypography(deck(''))).toBe('classic');
		expect(deckTypography(deck('preset: editorial\n'))).toBe('editorial');
		expect(deckTypography(deck('preset: brand\ntypography: festival\n'))).toBe('festival');
		expect(deckTypography(deck('typography: nonsense\n'))).toBe('classic');
	});

	it('writes the key, and drops it when it restates the preset', () => {
		expect(withTypography(deck(''), 'condensed')).toContain('typography: condensed');
		expect(withTypography(deck('preset: editorial\ntypography: condensed\n'), 'editorial')).not.toContain('typography:');
		expect(withTypography(deck('typography: condensed\n'), 'classic')).not.toContain('typography:');
	});
});
