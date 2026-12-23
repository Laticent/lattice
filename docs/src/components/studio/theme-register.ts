// The Studio side of the `theme:` register — a named look that sets the finish, alignment and accent
// family at once (lib/core/resolve-theme.js, and the table in lib/core/front-matter-key.js).
//
// The ENGINE resolves a theme; this file only has to agree with it. Three things the deck
// panel needs that the engine does not:
//
//   · what a row SHOWS — the deck's own key if it wrote one, else the theme's value, else
//     the engine default (`registerValue`);
//   · what a row WRITES — nothing when the choice equals what the theme already gives, so
//     picking the theme's own value clears the override instead of restating it
//     (`writeRegister`);
//   · how far the deck has drifted from its theme — the "Editorial · 2 changes" count and
//     the Reset that clears them (`themeChanges`, `clearThemeOverrides`).
//
// The table is read from the engine, not copied (HARD RULE #15). It comes through a DEFAULT
// import because front-matter-key.js is CommonJS outside the docs root: Rollup resolves a
// default import off it, not named ones (see lib/core/resolve-motion.mjs, which does the same).
// The only things added here are the human layer — a label and a blurb per theme — and the
// sample deck each picker tile renders live (`THEME_SAMPLE`, `themeSampleDeck`).
// Rot-guard: theme-register.test.ts.

import frontMatterKey from '../../../../lib/core/front-matter-key.js';
import { frontMatterKeySpan, getFrontMatterName, writeFrontMatterLine } from '../../lib/front-matter';
import { type FinishWords, finishLineValue, finishWords } from './deck-axes';
import { isSpectrumKey, mergeSpectrum, type SpectrumAxis, type SpectrumKey, spectrumRenders, writeSpectrumWord } from './spectrum-keys';

type ThemeTable = Record<string, { label: string; desc: string; values: Record<string, string> }>;
const ENGINE = frontMatterKey as unknown as {
	DECK_THEMES: ThemeTable;
	THEME_NAMES: readonly string[];
	THEME_KEYS: readonly string[];
	THEME_DEFAULTS: Record<string, string>;
	themeEffective: (name: string, key: string) => string | null;
	isDeckTheme: (value: unknown) => boolean;
	frontMatterScalar: (raw: string) => string;
	themeValue: (name: string, key: string) => string | null;
	themeValueOverSite: (name: string, key: string) => string | null;
};

export const THEME_KEYS: readonly string[] = ENGINE.THEME_KEYS;

/**
 * The theme keys that are the AUTHOR'S to keep: a theme RECOMMENDS a palette and a color mode
 * (engineering/decisions/2026-11-20-deck-preset-study.md §5 D1), but a deck that names its own has made a
 * choice the look picker must not undo. So these never count as drift from the theme, Reset never
 * clears them, and a picker tile keeps them — the tile shows the theme in the deck's own palette.
 */
export const AUTHOR_KEYS: readonly string[] = ['palette', 'color-mode'];

/** Keys the engine reads at COLUMN 0 only (`topLevelRegisterValue`): an indented line is someone else's key. */
const TOP_LEVEL_KEYS = new Set(['palette', 'color-mode']);
/** Keys whose value is more than one word (`chart-finish: tone ink`, `finish: atrium 40 clear`): read whole, not as a bare name. */
const MULTI_WORD_KEYS = new Set(['chart-finish', 'finish', 'spectrum', 'card-spectrum', 'trim-spectrum']);
/** Keys read case-sensitively: a saved palette is matched by its name as written. */
const CASE_KEPT_KEYS = new Set(['palette']);
export const THEME_NAMES: readonly string[] = ENGINE.THEME_NAMES;
/** The theme a deck with no `theme:` key is on — the house default, named. */
export const DEFAULT_THEME = 'classic';

export type ThemeEntry = { name: string; label: string; blurb: string };

/** The picker's entries, in the engine's order. */
export const THEME_ENTRIES: ThemeEntry[] = THEME_NAMES.map((name) => ({
	name,
	label: ENGINE.DECK_THEMES[name].label,
	blurb: ENGINE.DECK_THEMES[name].desc,
}));

/** The deck's theme — its `theme:` key when that names a known theme, else the default.
 *  An unknown name reads as the default here because the engine resolves it to nothing. */
export function themeOf(source: string): string {
	// Column 0 only, as the engine reads it (`topLevelFrontMatterValue`): an indented
	// `theme:` is someone else's nested key, and the picker could not rewrite it anyway.
	const span = frontMatterKeySpan(source, 'theme');
	const raw = span && !span.indent ? (getFrontMatterName(source, 'theme') || '').toLowerCase() : '';
	return ENGINE.isDeckTheme(raw) ? raw : DEFAULT_THEME;
}

/**
 * What the deck's theme RECOMMENDS for an author key (`palette`, `color-mode`) that the deck leaves to it,
 * or null: the deck writes its own, the theme recommends nothing, or (color mode) the deck pins a scheme
 * with a `-dark` palette, which a recommendation never overrides (lib/core/resolve-color-mode.js
 * `deckColorModeValue`). A control's Auto choice FOLLOWS the theme (the coordinator's ruling on P0), so its
 * label names this value: `Brina (theme)`, never a bare Auto that hides what renders.
 */
export function themeRecommendation(source: string, key: string): string | null {
	if (ownValue(source, key) !== undefined) return null;
	if (key === 'color-mode') {
		// A color word in the deck-wide `class:` is the pre-1.0 form: the engine ignores it, so it pins nothing.
		if (/-dark$/.test(ownValue(source, 'palette') ?? '')) return null;
	}
	const span = frontMatterKeySpan(source, 'theme');
	if (!span || span.indent) return null;
	const name = (getFrontMatterName(source, 'theme') ?? '').toLowerCase();
	// A theme's house-default palette leaves the palette to the site, as the preview renders it (deck-theme.ts).
	return name ? ENGINE.themeValueOverSite(name, key) : null;
}

/** The text an Auto head names for `key`: `<label> (theme)` — the value first, so a narrow control that
 *  truncates keeps it — while the theme's recommendation applies, else
 *  `fallback` (what Auto resolves to without one). `labelOf` turns a value into its display label; `isKnown` says
 *  whether this host can render the value (a palette it has). */
export function themeAutoLabel(
	source: string,
	key: string,
	fallback: string,
	labelOf: (value: string) => string = (v) => v,
	isKnown: (value: string) => boolean = () => true,
): string {
	const rec = themeRecommendation(source, key);
	// A palette this host cannot load falls back to the site's in the preview (deck-theme.ts `isKnownTheme`), so
	// the label must not name it either.
	return rec && isKnown(rec) ? `${labelOf(rec)} (theme)` : fallback;
}

/**
 * A TOP-LEVEL key's value as the ENGINE reads it (lib/core/front-matter-key.js `topLevelFrontMatterValue` +
 * `frontMatterScalar`): quotes and a trailing comment cut, a comment-only value '', an indented line ignored.
 * The deck panel's Theme, Color mode and class reads go through this, so `palette: # todo` or
 * `class: lead # dark later` shows what renders rather than the comment.
 */
export function deckScalar(source: string, key: string): string {
	const span = frontMatterKeySpan(source, key);
	if (!span || span.indent) return '';
	const line = source.slice(span.start, span.end);
	const raw = line.slice(line.indexOf(':') + 1).trim();
	return raw.startsWith('#') ? '' : ENGINE.frontMatterScalar(raw).trim();
}


/** What `key` resolves to under the theme alone, before any key the deck wrote. */
export function themeBaseline(source: string, key: string): string {
	return ENGINE.themeEffective(themeOf(source), key) ?? ENGINE.THEME_DEFAULTS[key] ?? '';
}

/**
 * What the deck ITSELF says about `key`, read the way the engine reads it
 * (`frontMatterValue` in lib/core/front-matter-key.js):
 *   · `undefined` — absent, or written empty / comment-only (`heading-rule:`, `rule: # todo`), so the
 *     theme applies;
 *   · `''` — written, but not a name the engine accepts, so the engine renders the default;
 *   · otherwise the value, lower-cased, with any trailing comment stripped.
 * Reading with `getFrontMatter` instead kept the comment (`short  # house` counted as a
 * change from Editorial) and treated an empty key differently from the render.
 */
function ownValue(source: string, key: string): string | undefined {
	const span = frontMatterKeySpan(source, key);
	if (!span || (span.indent && TOP_LEVEL_KEYS.has(key))) return undefined;
	const line = source.slice(span.start, span.end);
	const raw = line.slice(line.indexOf(':') + 1).trim();
	// Empty as the ENGINE reads it: no value, a comment only, or a quoted empty string (`palette: ""`), which
	// `frontMatterScalar` also reads as '' — so the theme applies, in the render and here alike.
	if (raw === '' || raw.startsWith('#') || ENGINE.frontMatterScalar(raw).trim() === '') return undefined;
	// A multi-word value through the engine's own scalar rule (quotes, a trailing comment), its words
	// single-spaced: a bare-name read drops `etch vivid` to '' and the row would show the default.
	if (MULTI_WORD_KEYS.has(key)) return ENGINE.frontMatterScalar(raw).trim().split(/\s+/).join(' ').toLowerCase();
	const name = getFrontMatterName(source, key) ?? '';
	return CASE_KEPT_KEYS.has(key) ? name : name.toLowerCase();
}

/** What a deck-panel row shows for `key`: the deck's own value, else the theme's. */
export function registerValue(source: string, key: string): string {
	const own = ownValue(source, key);
	// A spectrum key merges PER AXIS: the deck's own word on an axis wins, and an axis it leaves empty takes
	// the theme's (lib/core/resolve-spectrum.js `mergedValue`).
	if (isSpectrumKey(key)) return mergeSpectrum(key, own, ENGINE.themeValue(themeOf(source), key)) || ENGINE.THEME_DEFAULTS[key] || '';
	// `finish:` merges PER AXIS too (lib/core/resolve-finish.js `resolveFinish`): `finish: 40` on Editorial
	// keeps the theme's ledger. A word on no axis reads as a misspelled name, so the theme's name stays out.
	if (key === 'finish' && own) return finishLineValue(mergedFinish(own, themeBaseline(source, key))) || ENGINE.THEME_DEFAULTS[key] || '';
	if (own === undefined) return themeBaseline(source, key);
	return own || ENGINE.THEME_DEFAULTS[key] || '';
}

function mergedFinish(own: string, theme: string): FinishWords {
	const o = finishWords(own);
	const t = finishWords(theme);
	return { name: o.name ?? t.name, strength: o.strength ?? t.strength, mask: o.mask ?? t.mask };
}

/** The finish NAME the deck renders (`finish: atrium 40` → `atrium`): its own name, else its theme's, else `none`. */
export function deckFinishName(source: string): string {
	return finishWords(registerValue(source, 'finish')).name ?? 'none';
}

/** Set one word of the deck's `finish:` line (its name, strength or mask; null clears it), keeping the other
 *  axes. A word the theme already gives on that axis is left out, and the key goes once nothing is left. */
export function writeFinishWord(source: string, axis: keyof FinishWords, word: string | null): string {
	const own = finishWords(ownValue(source, 'finish'));
	const theme = finishWords(themeBaseline(source, 'finish'));
	const next: FinishWords = { ...own, [axis]: word || undefined };
	for (const a of ['name', 'strength', 'mask'] as const) if (next[a] && next[a] === theme[a]) next[a] = undefined;
	// `none` is the engine default: say it only to turn a theme's finish off.
	if (next.name === 'none' && !theme.name) next.name = undefined;
	return writeFrontMatterLine(source, 'finish', finishLineValue(next));
}

/** Write `key`, or clear it when `value` is what the theme already gives. */
export function writeRegister(source: string, key: string, value: string): string {
	return writeFrontMatterLine(source, key, value === themeBaseline(source, key) ? null : value);
}

/** Set one axis of a spectrum key (null clears it), keeping the deck's other words and leaving out any word the
 *  theme or the default already gives; the key goes once nothing is left. */
export function writeSpectrumAxis(source: string, key: SpectrumKey, axis: SpectrumAxis, word: string | null): string {
	const value = writeSpectrumWord(key, ownValue(source, key), ENGINE.themeValue(themeOf(source), key), axis, word);
	return writeFrontMatterLine(source, key, value || null);
}

/** The theme keys whose rendered value differs from what the theme alone would give. A key
 *  restated at the theme's own value is not a change, so it does not count. */
export function themeChanges(source: string): string[] {
	// A spectrum key compares what renders, axis by axis: `spectrum: top` restates a default and is no change.
	const same = (key: string) => (isSpectrumKey(key)
		? spectrumRenders(key, registerValue(source, key)) === spectrumRenders(key, themeBaseline(source, key))
		: registerValue(source, key) === themeBaseline(source, key));
	return THEME_KEYS.filter((key) => !AUTHOR_KEYS.includes(key) && ownValue(source, key) !== undefined && !same(key));
}

/** Remove every theme key the deck writes, so the theme renders exactly as named — except the
 *  author's own palette and color mode (`AUTHOR_KEYS`), which a Reset never strips. */
export function clearThemeOverrides(source: string): string {
	return THEME_KEYS.filter((key) => !AUTHOR_KEYS.includes(key)).reduce((s, key) => writeFrontMatterLine(s, key, null), source);
}

/**
 * Switch the deck to theme `name`, KEEPING every key the author wrote. The picker is a
 * radiogroup, and a radiogroup selects on arrow-key focus (Radix, like a native radio), so a
 * keyboard user moving through the four previews picks each one in turn. The first build
 * also cleared the family's overrides on every pick, which turned "look at the options" into
 * "lose your settings" one arrow press at a time. Now a pick only writes `theme:`; any key
 * that still differs shows as "N changes" with a Reset, which is the one place overrides are
 * removed, and only when asked.
 */
export function applyDeckTheme(source: string, name: string): string {
	return writeFrontMatterLine(source, 'theme', name === DEFAULT_THEME ? null : name);
}

/**
 * The one sample slide every theme tile in the picker renders. A row of three cards under a
 * kicker and a heading, because that single slide carries every surface a theme changes that a
 * small picture can still show: the page edge (bar, finish layer), the heading (alignment, rule),
 * the kicker (eyebrow) and the cards (lift, rails). Measured against a title slide and a table:
 * the title hid the bar, the rule and the cards; the table hid the cards.
 */
export const THEME_SAMPLE = `
<!-- @meta{cards-grid, class=three} -->

\`Q4 · Review\`

## Capacity plan

- Build ahead
  - Weekends.
- Re-route
  - Line 1.
- Extend
  - Shift two.
`;

/**
 * The sample deck for theme `name`'s tile: the deck's OWN front matter — so the tile renders in
 * the deck's palette and color mode — with `theme:` set to `name` and every theme-family key the
 * author wrote removed, so each tile shows the theme rather than the author's overrides of it.
 * The author's `palette:` and `color-mode:` stay (`AUTHOR_KEYS`, through `clearThemeOverrides`): they
 * beat a theme's recommendation on the real deck too, so the tile shows what a pick would render.
 * `size:` is dropped too: every tile box is 16:9 and the frame scales by width, so a portrait or
 * square deck would show only the top of the sample, cutting off the cards it was chosen for.
 * `fm` is the deck's front-matter block (`---…---`), or '' for a deck with none.
 */
export function themeSampleDeck(fm: string, name: string): string {
	const base = fm ? `${fm.replace(/\n*$/, '')}\n` : '';
	const withTheme = writeFrontMatterLine(base, 'theme', name === DEFAULT_THEME ? null : name);
	const block = writeFrontMatterLine(clearThemeOverrides(withTheme), 'size', null);
	return `${block.replace(/\n*$/, '')}\n${THEME_SAMPLE}`;
}
