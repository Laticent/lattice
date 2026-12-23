// @vitest-environment node
// The Marp bridge's round trip as the Studio reads it. Its own file because it holds Marp's `theme:` on purpose
// (tools/rename-vocabulary.map.json excludes the bridge's files from the retired-key check).
import { describe, expect, it } from 'vitest';
import { readFrontMatter } from '../playground/deck-config.js';
import { deckThemeName } from './deck-theme';

const fm = (body: string, deck = '# Deck') => `---\n${body}\n---\n\n${deck}`;

describe('a Marp bundle deck', () => {
	// The bundle writes the deck's `palette:` as Marp's `theme:` on top and its other keys in a settings block
	// (lib/export/bundle-front-matter.js). The Studio reads it folded, as the engine does, or the bundle
	// would open in the site palette.
	const bundle = '---\nmarp: true\ntheme: indaco\n---\n<script type="application/lattice-settings">\ncolor-mode: dark\n</script>\n# A\n';
	it('keeps its palette and color mode', () => {
		expect(deckThemeName(bundle)).toBe('indaco');
		expect(readFrontMatter(bundle).palette).toBe('indaco');
		expect(readFrontMatter(bundle)['color-mode']).toBe('dark');
	});
	it('a plain deck that writes Marp\'s key has no palette', () => {
		expect(deckThemeName(fm('theme: indaco'))).toBe(null);
	});
});
