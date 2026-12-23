// @vitest-environment node
// P0 of engineering/decisions/2026-11-20-deck-preset-study.md (§5 D1): the Playground's deck sheet shows what a theme
// RECOMMENDS for `palette`, `color-mode` and `drawing`, and the hand's baseline is the theme's (deck-config.js used to
// hard-code `boardroom`, now `clean`). No shipped theme sets them yet, so these arms run on a probe theme.
import { describe, expect, it } from 'vitest';
import { DECK_THEMES, withThemeTable } from '../../../lib/core/front-matter-key.js';
import { readFrontMatter, writeFrontMatter } from './deck-config.js';

const PROBE = { label: 'Probe', desc: '', values: { palette: 'atelier', 'color-mode': 'dark', drawing: 'sketch' } };
const withProbe = <T,>(f: () => T): T => withThemeTable({ ...DECK_THEMES, probe: PROBE }, f);
const deck = (...fm: string[]) => ['---', 'marp: true', ...fm, '---', '', '# Hi'].join('\n');

describe('deck-config — a theme recommendation (P0)', () => {
	it('reads the theme hand as the row value, and the recommended palette and color mode for the Auto label', () => {
		withProbe(() => {
			// Auto FOLLOWS a recommended palette or color mode, so the rows stay at Auto ('') and the
			// recommendation rides beside them for the label.
			expect(readFrontMatter(deck('theme: probe'))).toMatchObject({ palette: '', 'color-mode': '', drawing: 'sketch', themePalette: 'atelier', themeColorMode: 'dark' });
			expect(readFrontMatter(deck('theme: probe', 'palette: indaco', 'drawing: clean'))).toMatchObject({ palette: 'indaco', themePalette: '', drawing: 'clean' });
			// A pre-1.0 color word in `class:` pins nothing (the engine ignores it); a `-dark` palette does.
			expect(readFrontMatter(deck('theme: probe', 'class: light')).themeColorMode).toBe('dark');
			expect(readFrontMatter(deck('theme: probe', 'class: color-system')).themeColorMode).toBe('dark');
			expect(readFrontMatter(deck('theme: probe', 'palette: indaco-dark')).themeColorMode).toBe('');
			expect(readFrontMatter(deck('theme: probe', 'color-mode: light')).themeColorMode).toBe('');
		});
		// Control: a shipped theme names only the house-default palette, which leaves the palette to the site
		// (front-matter-key.js `themeValueOverSite`), so every row keeps its empty baseline.
		expect(readFrontMatter(deck('theme: editorial'))).toMatchObject({ palette: '', 'color-mode': '', drawing: '', themePalette: '', themeColorMode: '' });
	});

	it('writes `clean` as the override under a theme that recommends another hand, and omits the theme hand', () => {
		withProbe(() => {
			expect(writeFrontMatter(deck('theme: probe'), 'drawing', 'clean')).toMatch(/^drawing: clean$/m);
			expect(writeFrontMatter(deck('theme: probe', 'drawing: clean'), 'drawing', 'sketch')).not.toMatch(/^drawing:/m);
		});
		// Control: with no theme hand, clean is the omitted baseline, as before.
		expect(writeFrontMatter(deck('theme: editorial'), 'drawing', 'clean')).not.toMatch(/^drawing:/m);
	});

	it('reads every key the way the engine does: comments, quotes, comment-only and the -dark pin', () => {
		withProbe(() => {
			// The engine renders the theme under a comment-only key, so the label names it.
			expect(readFrontMatter(deck('theme: probe', 'palette: # todo')).themePalette).toBe('atelier');
			expect(readFrontMatter(deck('theme: probe', 'color-mode: # todo')).themeColorMode).toBe('dark');
			// A comment after the class is not a class token: `lead # dark later` pins nothing.
			expect(readFrontMatter(deck('theme: probe', 'class: lead # dark later')).themeColorMode).toBe('dark');
			// A `-dark` theme with a trailing comment still pins the scheme.
			expect(readFrontMatter(deck('theme: probe', 'palette: cuoio-dark # c')).themeColorMode).toBe('');
			// A quoted theme name with a trailing comment is still the theme.
			expect(readFrontMatter(deck("theme: 'probe' # c")).themePalette).toBe('atelier');
			// A written theme with a comment is the author's.
			expect(readFrontMatter(deck('theme: probe', 'palette: indaco # brand')).themePalette).toBe('');
		});
	});

	it('the Theme, Color mode and class rows read the value the engine reads, not the comment', () => {
		expect(readFrontMatter(deck('palette: # todo')).palette).toBe('');
		expect(readFrontMatter(deck('palette: cuoio  # brand')).palette).toBe('cuoio');
		expect(readFrontMatter(deck('color-mode: dark # pinned'))['color-mode']).toBe('dark');
		expect(readFrontMatter(deck('class: lead # dark later')).class).toBe('lead');
	});
});

