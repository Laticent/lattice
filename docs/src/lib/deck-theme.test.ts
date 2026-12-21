// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { describe, expect, it } from 'vitest';
import { DECK_THEMES, withThemeTable } from '../../../lib/core/front-matter-key.js';
import { deckThemeName, pinnedMode, resolveDeckTheme } from './deck-theme';

// A permissive registry for the tests — every built-in name we reference is "known".
const known = new Set(['indaco', 'cuoio', 'burgundy', 'laguna', 'my-brand']);
const isKnownTheme = (n: string) => known.has(n);

const fm = (body: string, deck = '# Deck') => `---\n${body}\n---\n\n${deck}`;

describe('deckThemeName', () => {
	it('reads the deck theme from front matter', () => {
		expect(deckThemeName(fm('palette: cuoio'))).toBe('cuoio');
	});
	it('unquotes a quoted value', () => {
		expect(deckThemeName(fm('palette: "cuoio-dark"'))).toBe('cuoio-dark');
	});
	it('is null when the deck declares none', () => {
		expect(deckThemeName(fm('size: 16:9'))).toBeNull();
		expect(deckThemeName('# No front matter')).toBeNull();
	});
	it('only reads the leading block, not a `palette:` in the body', () => {
		expect(deckThemeName('# Deck\n\npalette: cuoio')).toBeNull();
	});
});

describe('resolveDeckTheme — palette independence', () => {
	it('deck theme wins over the site palette', () => {
		const r = resolveDeckTheme(fm('palette: cuoio'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('cuoio');
		expect(r.fromDeck).toBe(true);
	});

	it('an un-themed deck adopts the site palette', () => {
		const r = resolveDeckTheme(fm('size: 16:9'), { sitePalette: 'burgundy', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('burgundy');
		expect(r.fromDeck).toBe(false);
	});

	it('an unknown deck theme falls back to the site palette (no 404)', () => {
		const r = resolveDeckTheme(fm('palette: typo-theme'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('indaco');
		expect(r.fromDeck).toBe(false);
	});

	it('honors a saved (non-builtin but registered) theme name', () => {
		const r = resolveDeckTheme(fm('palette: my-brand'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('my-brand');
		expect(r.fromDeck).toBe(true);
	});

	it('keeps a registered name that ITSELF ends in -dark (a saved theme whose base is not registered)', () => {
		// A Foundry theme saved as `noir-dark` — the base `noir` is NOT registered,
		// so stripping `-dark` would 404 `noir.css`. The exact name must survive so the
		// Studio memo finds it and passes its CSS as extraTheme.
		const known2 = (n: string) => n === 'noir-dark';
		const r = resolveDeckTheme(fm('palette: noir-dark'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme: known2 });
		expect(r.palette).toBe('noir-dark'); // NOT stripped to "noir"
		expect(r.fromDeck).toBe(true);
		expect(r.pinnedDark).toBe(true);
	});
});

describe('resolveDeckTheme — mode is a shared axis, deck-dark pins win', () => {
	it('an un-pinned deck follows the site mode', () => {
		const light = resolveDeckTheme(fm('palette: cuoio'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(light.mode).toBe('light');
		expect(light.pinnedDark).toBe(false);
		const dark = resolveDeckTheme(fm('palette: cuoio'), { sitePalette: 'indaco', siteMode: 'dark', isKnownTheme });
		expect(dark.mode).toBe('dark');
		expect(dark.pinnedDark).toBe(false);
	});

	it('a `-dark` deck theme pins dark and ignores a light site', () => {
		const r = resolveDeckTheme(fm('palette: cuoio-dark'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('cuoio'); // base palette; mode carries the dark
		expect(r.mode).toBe('dark');
		expect(r.pinnedDark).toBe(true);
		expect(r.fromDeck).toBe(true);
	});

	it('`color-mode: dark` pins dark even on an un-themed deck in a light site', () => {
		const r = resolveDeckTheme(fm('color-mode: dark'), { sitePalette: 'laguna', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('laguna');
		expect(r.mode).toBe('dark');
		expect(r.pinnedDark).toBe(true);
		expect(pinnedMode(r)).toBe('dark');
	});

	// Failing arm: restore the `class:` fallback in resolveDeckTheme and these pin a side again.
	it('a color word in the deck-wide `class:` is pre-1.0 and pins nothing', () => {
		for (const cls of ['dark', 'light', 'print']) {
			const r = resolveDeckTheme(fm(`class: ${cls}`), { sitePalette: 'laguna', siteMode: 'light', isKnownTheme });
			expect(r.pinnedDark, cls).toBe(false);
			expect(r.pinnedLight, cls).toBe(false);
			expect(r.colorMode, cls).toBe(null);
			expect(pinnedMode(r), cls).toBeUndefined();
		}
	});

	it('an un-pinned deck yields no forced mode (follows the site)', () => {
		const r = resolveDeckTheme(fm('palette: cuoio'), { sitePalette: 'indaco', siteMode: 'dark', isKnownTheme });
		expect(pinnedMode(r)).toBeUndefined();
	});

	it('deck theme + `color-mode: dark` → themed AND dark-pinned', () => {
		const r = resolveDeckTheme(fm('palette: cuoio\ncolor-mode: dark'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('cuoio');
		expect(r.mode).toBe('dark');
		expect(r.pinnedDark).toBe(true);
		expect(r.fromDeck).toBe(true);
	});
});

describe('resolveDeckTheme — the first-class color-mode: key', () => {
	it('`color-mode: dark` pins dark on a light site (like the legacy alias)', () => {
		const r = resolveDeckTheme(fm('color-mode: dark'), { sitePalette: 'laguna', siteMode: 'light', isKnownTheme });
		expect(r.mode).toBe('dark');
		expect(r.pinnedDark).toBe(true);
		expect(r.colorMode).toBe('dark');
		expect(pinnedMode(r)).toBe('dark');
	});

	it('`color-mode: light` pins light on a dark site', () => {
		const r = resolveDeckTheme(fm('color-mode: light'), { sitePalette: 'laguna', siteMode: 'dark', isKnownTheme });
		expect(r.mode).toBe('light');
		expect(r.pinnedLight).toBe(true);
		expect(r.colorMode).toBe('light');
	});

	it('`color-mode: system` does NOT pin — follows the site as ambient (section token follows the OS)', () => {
		const r = resolveDeckTheme(fm('color-mode: system'), { sitePalette: 'indaco', siteMode: 'dark', isKnownTheme });
		expect(r.pinnedDark).toBe(false);
		expect(r.pinnedLight).toBe(false);
		expect(r.mode).toBe('dark'); // ambient = the site mode
		expect(r.colorMode).toBe('system');
		expect(pinnedMode(r)).toBeUndefined();
	});

	it('`color-mode: inherited` does NOT pin — adopts the site (host) mode', () => {
		const r = resolveDeckTheme(fm('color-mode: inherited'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.pinnedDark).toBe(false);
		expect(r.pinnedLight).toBe(false);
		expect(r.mode).toBe('light');
		expect(r.colorMode).toBe('inherited');
		expect(pinnedMode(r)).toBeUndefined();
	});

	it('`color-mode: print` is recognized and pins NEITHER (the section.print band overrides the canvas)', () => {
		const r = resolveDeckTheme(fm('color-mode: print'), { sitePalette: 'indaco', siteMode: 'dark', isKnownTheme });
		expect(r.colorMode).toBe('print');
		expect(r.pinnedDark).toBe(false);
		expect(r.pinnedLight).toBe(false);
		expect(pinnedMode(r)).toBeUndefined();
	});

	it('`color-mode:` decides even beside a pre-1.0 `class: dark`', () => {
		const r = resolveDeckTheme(fm('class: dark\ncolor-mode: light'), { sitePalette: 'indaco', siteMode: 'dark', isKnownTheme });
		expect(r.mode).toBe('light');
		expect(r.pinnedLight).toBe(true);
		expect(r.colorMode).toBe('light');
	});

	it('`color-mode:` overrides a `-dark` theme (explicit system defers to the viewer)', () => {
		const r = resolveDeckTheme(fm('palette: cuoio-dark\ncolor-mode: system'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.palette).toBe('cuoio');
		expect(r.pinnedDark).toBe(false);
		expect(r.colorMode).toBe('system');
	});

	it('an INDENTED `color-mode:` is not the deck register — the preview must not pin off a nested key', () => {
		// `^\s*color-mode:` matched a key nested under another one (and a line inside a
		// `style: |` block scalar). The engine reads this register at column 0, because
		// `--print` and the export boundary WRITE it there; a preview that pinned dark
		// off a nested key showed a mode the render would not produce.
		const r = resolveDeckTheme(fm('foo:\n  color-mode: dark'), { sitePalette: 'indaco', siteMode: 'light', isKnownTheme });
		expect(r.colorMode).toBe(null);
		expect(r.pinnedDark).toBe(false);
	});

	it('an INDENTED `class:` is not the deck register either', () => {
		const r = resolveDeckTheme(fm('style: |\n  class: dark\npalette: indaco'), { sitePalette: 'laguna', siteMode: 'light', isKnownTheme });
		expect(r.pinnedDark).toBe(false);
		expect(r.colorMode).toBe(null);
	});
});

// P0 of engineering/decisions/2026-11-20-deck-preset-study.md (§5 D1): a theme RECOMMENDS a palette and a
// color mode. No shipped theme sets either yet, so these arms run on a probe theme.

describe('resolveDeckTheme — a theme recommendation (P0)', () => {
	const PROBE = { label: 'Probe', desc: '', values: { palette: 'burgundy', 'color-mode': 'dark' } };
	const withProbe = <T,>(f: () => T): T => withThemeTable({ ...DECK_THEMES, probe: PROBE }, f);
	const site = { sitePalette: 'indaco', siteMode: 'light' as const, isKnownTheme };

	it('renders the theme palette and mode when the deck names neither', () => {
		withProbe(() => {
			const r = resolveDeckTheme(fm('theme: probe'), site);
			expect(r).toMatchObject({ palette: 'burgundy', fromDeck: true, mode: 'dark', pinnedDark: true, colorMode: 'dark' });
			expect(deckThemeName(fm('theme: probe'))).toBe('burgundy');
		});
		// Control: outside the probe the name recommends nothing, so the site decides.
		expect(resolveDeckTheme(fm('theme: probe'), site)).toMatchObject({ palette: 'indaco', fromDeck: false, mode: 'light' });
	});

	it('a key the deck writes, or a -dark theme, wins over the recommendation; a class word does not', () => {
		withProbe(() => {
			expect(resolveDeckTheme(fm('theme: probe\npalette: laguna\ncolor-mode: light'), site)).toMatchObject({ palette: 'laguna', mode: 'light' });
			expect(resolveDeckTheme(fm('theme: probe\nclass: light'), site)).toMatchObject({ mode: 'dark', colorMode: 'dark' });
			expect(resolveDeckTheme(fm('theme: probe\npalette: cuoio-dark'), site)).toMatchObject({ mode: 'dark', pinnedDark: true, colorMode: null });
		});
	});
});

describe('deckThemeName — the engine scalar rule', () => {
	it('reads a quoted value with a trailing comment as the engine does', () => {
		expect(deckThemeName(fm('palette: "cuoio" # brand'))).toBe('cuoio');
		expect(deckThemeName(fm('palette: cuoio  # brand'))).toBe('cuoio');
		expect(deckThemeName(fm('palette: # todo'))).toBe(null);
	});
});

// Each shipped theme names the house-default palette (lib/core/front-matter-key.js `THEME_PALETTE`), which ranks below
// the site's palette here: only the deck's own `palette:`, or a theme's other palette, is the deck's.
describe('resolveDeckTheme — a shipped theme follows the site palette', () => {
	const site = { sitePalette: 'indaco', siteMode: 'light' as const, isKnownTheme };
	it('theme: editorial with no palette: renders in the site palette, not from the deck', () => {
		for (const name of ['classic', 'editorial', 'brand', 'minimal']) {
			expect(resolveDeckTheme(fm(`theme: ${name}`), site), name).toMatchObject({ palette: 'indaco', fromDeck: false, mode: 'light' });
			expect(deckThemeName(fm(`theme: ${name}`)), name).toBeNull();
		}
		// Control: the deck's own palette: is the deck's.
		expect(resolveDeckTheme(fm('theme: editorial\npalette: cuoio'), site)).toMatchObject({ palette: 'cuoio', fromDeck: true });
	});
});
