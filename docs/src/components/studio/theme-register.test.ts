// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DECK_THEMES, frontMatterName, withThemeTable } from '../../../../lib/core/front-matter-key.js';
import { AUTHOR_KEYS, applyDeckTheme, clearThemeOverrides, deckFinishName, deckScalar, registerValue, THEME_ENTRIES, THEME_KEYS, THEME_NAMES, THEME_SAMPLE, themeAutoLabel, themeChanges, themeOf, themeRecommendation, themeSampleDeck, writeFinishWord, writeRegister } from './theme-register';

const deck = (...fm: string[]) => ['---', 'palette: indaco', ...fm, '---', '', '# Hi'].join('\n');
const fmOf = (src: string) => src.split('---')[1];

describe('deck-theme — the Studio agrees with the engine about a theme', () => {
	it('every engine theme has a picker entry, in the engine order', () => {
		expect(THEME_ENTRIES.map((e) => e.name)).toEqual([...THEME_NAMES]);
		for (const e of THEME_ENTRIES) expect(e.label && e.blurb).toBeTruthy();
	});

	it('a row shows the theme value until the deck writes its own — the same answer the engine gives', () => {
		const src = deck('theme: editorial');
		for (const key of THEME_KEYS) {
			// The engine answers null for a key the theme leaves at default; the row then shows
			// that default, so compare only where the engine has an opinion.
			const engine = frontMatterName(fmOf(src), key);
			if (engine !== null) expect(registerValue(src, key)).toBe(engine);
		}
		expect(registerValue(src, 'heading-rule')).toBe('short');
		expect(registerValue(deck('theme: editorial', 'heading-rule: none'), 'heading-rule')).toBe('none');
		expect(registerValue(deck(), 'heading-rule')).toBe('auto');
	});

	it('writing the theme value clears the override instead of restating it', () => {
		const src = deck('theme: editorial', 'heading-rule: none');
		expect(writeRegister(src, 'heading-rule', 'short')).toBe(deck('theme: editorial'));
		// The engine default is a real override under a theme that changes it…
		expect(writeRegister(deck('theme: editorial'), 'heading-rule', 'auto')).toBe(deck('theme: editorial', 'heading-rule: auto'));
		// …and a no-op write with no theme, exactly as before themes existed.
		expect(writeRegister(deck(), 'heading-rule', 'auto')).toBe(deck());
	});

	it('counts the drift from the theme, and Reset clears exactly that family', () => {
		const src = deck('theme: brand', 'heading-rule: none', 'eyebrow: dot', 'footer: Confidential');
		// `eyebrow: dot` restates Brand-forward's own value, so it is not a change.
		expect(themeChanges(src)).toEqual(['heading-rule']);
		expect(clearThemeOverrides(src)).toBe(deck('theme: brand', 'footer: Confidential'));
	});

	it('picking a theme keeps what the author wrote; the default writes no key', () => {
		// The picker selects on arrow-key focus, so a pick must never delete the author's keys.
		const src = deck('theme: editorial', 'heading-rule: none', 'card-lift: off');
		const picked = applyDeckTheme(src, 'minimal');
		expect(picked).toBe(deck('theme: minimal', 'heading-rule: none', 'card-lift: off'));
		// `heading-rule: none` is Minimal's own value, so it stops counting as a change; `card-lift: off` too.
		expect(themeChanges(picked)).toEqual([]);
		expect(applyDeckTheme(deck('theme: minimal'), 'classic')).toBe(deck());
	});

	it('an unknown theme name reads as the default, as the engine resolves it', () => {
		expect(themeOf(deck('theme: editorail'))).toBe('classic');
		expect(themeOf(deck('theme: Editorial'))).toBe('editorial');
	});

	it('reads a key the way the engine does — comment stripped, empty means the theme', () => {
		const ed = (...fm: string[]) => deck('theme: editorial', ...fm);
		for (const [src, rendered] of [
			[ed('heading-rule: short  # house'), 'short'],
			[ed('rule:'), 'short'],
			[ed('rule: # todo'), 'short'],
			[ed('heading-rule: none # x'), 'none'],
		] as const) {
			expect(frontMatterName(fmOf(src), 'heading-rule')).toBe(rendered);
			expect(registerValue(src, 'heading-rule')).toBe(rendered);
		}
		// A restated value with a comment is not a change; an empty key is not one either.
		expect(themeChanges(ed('heading-rule: short  # house'))).toEqual([]);
		expect(themeChanges(ed('rule:'))).toEqual([]);
		expect(themeChanges(ed('heading-rule: none'))).toEqual(['heading-rule']);
	});

	it('a nested theme: is not the deck theme, for the Studio as for the engine', () => {
		const src = ['---', 'pptx:', '  theme: brand', '---', '', '# Hi'].join('\n');
		expect(themeOf(src)).toBe('classic');
		expect(frontMatterName(fmOf(src), 'spectrum')).toBeNull();
	});


	it('a picker tile renders the deck in its own theme and mode, at 16:9, showing the pure theme', () => {
		const fm = '---\npalette: cuoio\ncolor-mode: dark\nsize: 4k\ntheme: brand\nheading-rule: none\nfinish: halo\n---';
		const tile = themeSampleDeck(fm, 'editorial');
		const head = tile.split('\n---\n')[0];
		// The deck's theme and mode ride along, so the tile looks like THIS deck…
		for (const kept of ['palette: cuoio', 'color-mode: dark']) expect(head).toContain(kept);
		// …but not its size: every tile box is 16:9, and a portrait deck would crop the cards away.
		expect(head).not.toContain('size:');
		// …the theme is the tile's, and the author's overrides are gone, so it shows the look itself.
		expect(head).toContain('theme: editorial');
		expect(head).not.toMatch(/heading-rule:|finish:|theme: brand/);
		expect(tile.endsWith(THEME_SAMPLE)).toBe(true);
		// Classic writes no key; a deck with no front matter still gets a well-formed block.
		expect(themeSampleDeck(fm, 'classic')).not.toContain('theme:');
		expect(themeSampleDeck('', 'minimal').startsWith('---\ntheme: minimal\n---\n')).toBe(true);
	});
});

describe('deck-theme — Reset never reaches into a `style: |` block (followups.d/2391-p3)', () => {
	it('clears the real overrides and leaves CSS lines named like registers alone', () => {
		const src = deck('theme: brand', 'card-lift: off', 'style: |', '  card-lift: on', '  heading-rule: short');
		expect(themeChanges(deck('theme: brand', 'style: |', '  card-lift: on', '  heading-rule: short'))).toEqual([]);
		expect(clearThemeOverrides(src)).toBe(deck('theme: brand', 'style: |', '  card-lift: on', '  heading-rule: short'));
	});
});

// P0 of engineering/decisions/2026-11-20-deck-preset-study.md: a theme RECOMMENDS `palette`, `color-mode`, `mode`,
// `chart-finish`, `color-intensity` and a finish's strength and mask (D1). No shipped theme sets them yet, so the arms below run on a probe theme.
const PROBE = { label: 'Probe', desc: 'test only', values: { palette: 'atelier', 'color-mode': 'dark', 'chart-finish': 'tone ink', 'color-intensity': 'vivid', finish: 'atrium 40 clear', rule: 'short' } };
const withProbe = <T,>(fn: () => T): T => withThemeTable({ ...DECK_THEMES, probe: PROBE }, fn);
const bare = (...fm: string[]) => ['---', ...fm, '---', '', '# Hi'].join('\n');

describe('deck-theme — the recommendation keys (P0)', () => {
	it('reads a multi-word value whole, and a theme in its own case', () => {
		expect(registerValue(bare('chart-finish: tone ink'), 'chart-finish')).toBe('tone ink');
		expect(registerValue(bare('chart-finish: "tone  Ink"  # house'), 'chart-finish')).toBe('tone ink');
		expect(registerValue(bare('finish: Atrium 40 clear'), 'finish')).toBe('atrium 40 clear');
		expect(registerValue(bare('palette: NoirStudio'), 'palette')).toBe('NoirStudio');
		// Control: a single-word key still reads as the bare, lower-cased name it always did.
		expect(registerValue(bare('heading-rule: Short'), 'heading-rule')).toBe('short');
		// A top-level key nested under another block is not the deck's key.
		expect(registerValue(bare('foo:', '  palette: indaco'), 'palette')).toBe('cuoio');
	});

	it('shows the theme recommendation until the deck writes its own', () => {
		withProbe(() => {
			const src = bare('theme: probe');
			expect(registerValue(src, 'palette')).toBe('atelier');
			expect(registerValue(src, 'color-mode')).toBe('dark');
			expect(registerValue(src, 'chart-finish')).toBe('tone ink');
			expect(registerValue(src, 'color-intensity')).toBe('vivid');
			expect(registerValue(src, 'finish')).toBe('atrium 40 clear');
			// `finish:` merges per axis: the deck's word on an axis, the theme's on the others.
			expect(registerValue(bare('theme: probe', 'finish: 60'), 'finish')).toBe('atrium 60 clear');
			expect(registerValue(bare('theme: probe', 'finish: halo open'), 'finish')).toBe('halo 40 open');
			// A word on no axis is a misspelled name: the theme's name stays out, as in the engine.
			expect(registerValue(bare('theme: probe', 'finish: atrum'), 'finish')).toBe('atrum 40 clear');
			expect(registerValue(bare('theme: probe', 'palette: indaco'), 'palette')).toBe('indaco');
			expect(registerValue(bare('theme: probe', 'chart-finish: etch'), 'chart-finish')).toBe('etch');
			// The retired `marks:` speaks for nothing, as in the engine.
			expect(registerValue(bare('theme: probe', 'marks: pigment'), 'chart-finish')).toBe('tone ink');
		});
	});

	it('names what Auto follows: the recommendation, only while the deck leaves the key to the theme', () => {
		withProbe(() => {
			expect(themeRecommendation(bare('theme: probe'), 'palette')).toBe('atelier');
			expect(themeRecommendation(bare('theme: probe'), 'color-mode')).toBe('dark');
			expect(themeRecommendation(bare('theme: probe', 'palette: indaco'), 'palette')).toBe(null);
			// A pre-1.0 color word in `class:` pins nothing: the engine ignores it, so the recommendation applies.
			expect(themeRecommendation(bare('theme: probe', 'class: color-system'), 'color-mode')).toBe('dark');
			expect(themeRecommendation(bare('theme: probe', 'palette: cuoio-dark'), 'color-mode')).toBe(null);
			expect(themeRecommendation(bare('foo:', '  theme: probe'), 'palette')).toBe(null);
		});
		// A shipped theme names the house-default palette, which leaves the palette to the site (`themeValueOverSite`),
		// and no color mode.
		expect(themeRecommendation(bare('theme: editorial'), 'palette')).toBe(null);
		expect(themeRecommendation(bare('theme: editorial'), 'color-mode')).toBe(null);
		// A quoted empty value, a comment-only value and a trailing comment read as the engine reads them.
		withProbe(() => {
			expect(themeRecommendation(bare('theme: probe', 'palette: ""'), 'palette')).toBe('atelier');
			expect(themeRecommendation(bare('theme: probe', 'color-mode: # todo'), 'color-mode')).toBe('dark');
			expect(themeRecommendation(bare('theme: probe', 'palette: indaco # brand'), 'palette')).toBe(null);
		});
	});

	it('the drawer Auto head reads `<label> (theme)` while the recommendation applies', () => {
		const cap = (v: string) => v[0].toUpperCase() + v.slice(1);
		withProbe(() => {
			expect(themeAutoLabel(bare('theme: probe'), 'palette', 'Indaco', cap)).toBe('Atelier (theme)');
			expect(themeAutoLabel(bare('theme: probe'), 'color-mode', "Theme's own", cap)).toBe('Dark (theme)');
			// A pre-1.0 `class: dark` pins nothing (the engine ignores it), so the recommendation still applies.
			expect(themeAutoLabel(bare('theme: probe', 'class: dark'), 'color-mode', "Theme's own", cap)).toBe('Dark (theme)');
			expect(themeAutoLabel(bare('theme: probe', 'palette: indaco-dark'), 'color-mode', "Theme's own", cap)).toBe("Theme's own");
		});
		expect(themeAutoLabel(bare('palette: cuoio'), 'palette', 'Indaco', cap)).toBe('Indaco');
		// A palette this host cannot render is not named: the preview falls back to the site's.
		withProbe(() => {
			expect(themeAutoLabel(bare('theme: probe'), 'palette', 'Indaco', cap, (n) => n !== 'atelier')).toBe('Indaco');
		});
	});

	it('Reset and the drift count never touch the author theme or color mode', () => {
		expect(AUTHOR_KEYS).toEqual(['palette', 'color-mode']);
		withProbe(() => {
			const src = bare('theme: probe', 'palette: indaco', 'color-mode: light', 'chart-finish: etch', 'heading-rule: none');
			expect(themeChanges(src)).toEqual(['heading-rule', 'chart-finish']);
			expect(clearThemeOverrides(src)).toBe(bare('theme: probe', 'palette: indaco', 'color-mode: light'));
		});
		// Control: with no theme at all, Reset still keeps them.
		expect(clearThemeOverrides(bare('palette: indaco', 'color-mode: dark', 'heading-rule: none'))).toBe(bare('palette: indaco', 'color-mode: dark'));
	});

	it('a picker tile keeps the deck theme and color mode, and drops every other override', () => {
		const fm = '---\npalette: indaco\ncolor-mode: dark\nchart-finish: tone\nfinish: atrium 80\n---';
		const tile = themeSampleDeck(fm, 'editorial');
		expect(tile).toContain('palette: indaco');
		expect(tile).toContain('color-mode: dark');
		expect(tile).not.toContain('chart-finish:');
		expect(tile).not.toContain('finish:');
	});
});

describe('deckScalar — the deck panel reads a key the way the engine does', () => {
	it('cuts quotes and a trailing comment, reads a comment-only value as empty, ignores an indented line', () => {
		expect(deckScalar(bare('palette: cuoio  # brand'), 'palette')).toBe('cuoio');
		expect(deckScalar(bare('palette: "NoirStudio"'), 'palette')).toBe('NoirStudio');
		expect(deckScalar(bare('palette: # todo'), 'palette')).toBe('');
		expect(deckScalar(bare('class: lead # dark later'), 'class')).toBe('lead');
		expect(deckScalar(bare('foo:', '  palette: cuoio'), 'palette')).toBe('');
		expect(deckScalar(bare(), 'palette')).toBe('');
	});
});


describe('the finish line: one key, three words (name, strength, mask)', () => {
	it('reads the name the deck renders, its own or its theme\'s', () => {
		expect(deckFinishName(bare('finish: atrium 40 clear'))).toBe('atrium');
		expect(deckFinishName(bare('theme: editorial', 'finish: 40'))).toBe('ledger');
		expect(deckFinishName(bare('theme: editorial'))).toBe('ledger');
		expect(deckFinishName(bare('title: x'))).toBe('none');
	});

	it('writes one word and keeps the line\'s others', () => {
		// The writer may quote a value with a space (`finish: "halo 40 clear"`); the engine reads either.
		const fm = (s: string) => (s.split('---')[1] ?? '').replace(/"/g, '');
		// Failing arm: write the name with writeRegister (the whole line) and the strength and mask are lost.
		expect(fm(writeFinishWord(bare('finish: atrium 40 clear'), 'name', 'halo'))).toContain('finish: halo 40 clear');
		expect(fm(writeFinishWord(bare('finish: atrium 40 clear'), 'strength', 'full'))).toContain('finish: atrium full clear');
		expect(fm(writeFinishWord(bare('finish: atrium 40 clear'), 'mask', null))).toContain('finish: atrium 40\n');
		expect(fm(writeFinishWord(bare('finish: atrium'), 'mask', 'spot-tr'))).toContain('finish: atrium spot-tr');
		// The theme's own name is left to the theme, and `none` is said only to turn a theme's finish off.
		expect(fm(writeFinishWord(bare('theme: editorial'), 'strength', '40'))).toContain('finish: 40');
		expect(fm(writeFinishWord(bare('theme: editorial', 'finish: 40'), 'name', 'ledger'))).toContain('finish: 40');
		expect(fm(writeFinishWord(bare('theme: editorial'), 'name', 'none'))).toContain('finish: none');
		expect(fm(writeFinishWord(bare('finish: atrium'), 'name', 'none'))).not.toContain('finish:');
		expect(fm(writeFinishWord(bare('finish: 40'), 'strength', null))).not.toContain('finish:');
	});
});
