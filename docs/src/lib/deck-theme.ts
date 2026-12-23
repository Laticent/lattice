// Deck theme independence — the deck's own `palette:` front matter is authoritative;
// the site palette is only a fallback for a deck that declares none.
//
// WHY THIS EXISTS
// Every docs preview surface used to read the site's `<html data-palette/-mode>`
// and hand it to the engine as an EXPLICIT theme, which overrides the deck's own
// `palette:` directive (lib/engine/index.js render(): `if (theme) globalBase.theme =
// theme`). So a themed deck rendered in whatever palette the website chrome
// happened to be on, and flipping the website palette re-styled a deck that had
// pinned its own — the two were fused into one global attribute. This pure helper
// splits them back into the two independent axes the user actually wants:
//
//   • PALETTE — the deck's `palette:` wins when present; the site palette is the
//     fallback for an un-themed deck. Changing the website palette never touches a
//     self-themed deck; a deck's theme never touches the website chrome.
//   • MODE (light/dark) — a SHARED axis: the site's light/dark drives a deck that
//     doesn't pin its own. But an explicit deck pin (`color-mode: dark|light`, a
//     `<name>-dark` palette, or a slide's own `@meta{class=dark}`, which is
//     section-scoped and already survives on its own) is authoritative and ignores
//     the site mode.
//
// A deck's THEME recommends a palette and a color mode too (engineering/decisions/
// 2026-11-20-deck-preset-study.md §5 D1): an absent `palette:` / `color-mode:` reads as the
// theme's, exactly as the engine reads it (lib/core/front-matter-key.js
// `topLevelRegisterValue`), so the preview renders the palette the export does. The theme
// TABLE is the engine's, imported (HARD RULE #15); the rule that applies it is mirrored here.
//
// Pure (its own tiny front-matter reader, matching the engine's
// `parseFrontMatter` regex, and the engine's theme table as its one import) so BOTH the TS surfaces (Studio, single-slide) and the
// JS ones (playground-engine) can share ONE implementation instead of each re-reading
// front matter and re-deciding precedence. See engineering/decisions/
// 2026-07-08-deck-theme-independence.md.

/** The raw leading `---\n…\n---` front-matter block body, or '' when absent.
 *  CRLF-tolerant, matching lib/engine/directives.js parseFrontMatter. */
import frontMatterKey from '../../../lib/core/front-matter-key.js';
import settingsBlockFold from '../../../lib/core/settings-block-fold.js';

/** The engine's theme lookup, through a DEFAULT import: front-matter-key.js is CommonJS outside the
 *  docs root, and Rollup resolves a default import off it, not named ones (theme-register.ts does the same). */
const FOLD = settingsBlockFold as unknown as { foldSettingsBlock: (source: string) => string };
const DECK_THEMES = frontMatterKey as unknown as { themeValueOverSite: (name: string, key: string) => string | null; frontMatterScalar: (raw: string) => string };

function frontMatterBody(source: string): string {
	// A Marp bundle carries its palette as Marp's `theme:` and the rest in a settings block: read it folded, as the engine does.
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(FOLD.foldSettingsBlock(String(source ?? '')));
	return m ? m[1] : '';
}


/** The deck's own `palette:` directive value, trimmed, or null when it declares none.
 *  Reads only the leading front-matter block (a deck-level global, like the engine),
 *  and only a TOP-LEVEL key: the engine's `parseFrontMatter` anchors at column 0 (#2050),
 *  so a `palette:` nested under another block is not the deck's palette. */
export function deckThemeName(source: string): string | null {
	return ownThemeName(source) ?? themeRecommends(source, 'palette');
}

/** The `palette:` the deck itself WRITES (top-level), or null — no theme fallback. */
function ownThemeName(source: string): string | null {
	const m = lastLine(/^palette[ \t]*:[ \t]*(.*)$/gm, frontMatterBody(source));
	if (!m) return null;
	const v = scalar(m[1]).trim();
	return v || null;
}

/** A value read by the engine's own scalar rule (quotes, a trailing comment); a comment-only value reads as ''. */
function scalar(raw: string): string {
	const t = raw.trim();
	return t.startsWith('#') ? '' : DECK_THEMES.frontMatterScalar(t);
}

/** What the deck's top-level `theme:` recommends for `key`, or null (no theme, an unknown one, or a
 *  theme that leaves the key alone). A theme's house-default palette leaves the palette to the site
 *  (front-matter-key.js `themeValueOverSite`): only the deck's own `palette:`, or a theme's other palette, is `fromDeck`. */
function themeRecommends(source: string, key: string): string | null {
	const m = lastLine(/^theme[ \t]*:[ \t]*(.*)$/gm, frontMatterBody(source));
	if (!m) return null;
	const name = scalar(m[1]).trim();
	return name ? DECK_THEMES.themeValueOverSite(name, key) : null;
}

/** `color-mode:` at COLUMN 0, the way the engine and every writer (`--print`, the Studio's
 *  front-matter writer, the Export-to-Marp boundary) read it: an indented key may be nested under
 *  another one or sit inside a `style: |` block scalar. Mirrors `topLevelFrontMatterValue` in
 *  lib/core/front-matter-key.js, which this module cannot import (Rollup will not read named
 *  exports off a CJS file outside the docs root). */
const COLOR_MODE_LINE = /^color-mode[ \t]*:[ \t]*(.*)$/gm;

/** The LAST matching line: a repeated key reads as its last value, as the engine and
 *  `topLevelFrontMatterValue` read it (#3050, D1). `re` must carry the `g` and `m` flags. */
function lastLine(re: RegExp, body: string): RegExpMatchArray | null {
	return [...body.matchAll(re)].pop() ?? null;
}

/** The five first-class `color-mode:` values. `inherited` adopts the host (site) mode;
 *  `system` follows the OS; `print` renders the whole deck in the B&W-safe ink-on-white
 *  print band (section.print) — a medium, not a scheme, so it pins neither light nor dark
 *  (the band overrides the canvas). Mirrors lib/core/resolve-color-mode.js COLOR_MODE_NAMES. */
export type ColorMode = 'light' | 'dark' | 'system' | 'inherited' | 'print';

/** The deck's `color-mode:` value (front matter), or null when it declares none. A color word in the
 *  deck-wide `class:` is pre-1.0 and sets nothing (lib/core/deck-class-register.js). */
export function deckColorMode(source: string): ColorMode | null {
	const m = lastLine(COLOR_MODE_LINE, frontMatterBody(source));
	const own = m ? scalar(m[1]).trim() : '';
	// The deck's theme answers only for an absent or empty key, and never over a `-dark` palette the deck
	// names — lib/core/resolve-color-mode.js `deckColorModeValue`, which this mirrors.
	const themePin = /-dark$/.test(ownThemeName(source) ?? '');
	const v = (own || (themePin ? '' : (themeRecommends(source, 'color-mode') ?? ''))).toLowerCase();
	return v === 'light' || v === 'dark' || v === 'system' || v === 'inherited' || v === 'print' ? v : null;
}

export type ResolvedDeckTheme = {
	/** Base palette name to render with (never a `-dark` variant — mode carries that). */
	palette: string;
	/** Effective light/dark: the deck's pin when it has one, else the site mode. */
	mode: 'light' | 'dark';
	/** The deck pins dark (`color-mode: dark` or a `-dark` palette) — ignore site mode. */
	pinnedDark: boolean;
	/** The deck pins light (`color-mode: light`) — ignore a dark site mode. */
	pinnedLight: boolean;
	/** The deck's authored `color-mode:` value, or null. `system`/`inherited` don't PIN
	 *  a light/dark side (the section tokens follow the OS / host); the drawer reflects it. */
	colorMode: ColorMode | null;
	/** The palette came from the deck's own `palette:`, not the site fallback. */
	fromDeck: boolean;
};

/** The mode a caller should force on the render (DeckPreview's modeOverride), or
 *  undefined when the deck follows the shared site mode. */
export function pinnedMode(r: ResolvedDeckTheme): 'light' | 'dark' | undefined {
	return r.pinnedDark ? 'dark' : r.pinnedLight ? 'light' : undefined;
}

/**
 * Resolve the palette + mode a deck should render with, given the current site
 * (website) palette + mode. `isKnownTheme(name)` gates whether a deck's declared
 * `palette:` is honored — an unknown/misspelled name falls through to the site
 * palette (the deck-config drawer already surfaces the "unknown theme" note), so a
 * typo never blanks the preview with a 404 theme fetch. `name` is passed BOTH bare
 * and with any `-dark` stripped, so a caller can accept either form.
 */
export function resolveDeckTheme(
	source: string,
	opts: { sitePalette: string; siteMode: 'light' | 'dark'; isKnownTheme: (name: string) => boolean },
): ResolvedDeckTheme {
	const raw = deckThemeName(source);
	let palette = opts.sitePalette;
	let fromDeck = false;
	let darkTheme = false;

	if (raw) {
		const isDarkVariant = /-dark$/.test(raw);
		const base = raw.replace(/-dark$/, '');
		// Prefer an EXACT-name match before stripping `-dark`. A saved (Foundry)
		// theme is registered under its FULL name and may legitimately end in `-dark`
		// (e.g. `noir-dark`, whose base `noir` is NOT separately registered) — stripping
		// it would fetch a nonexistent `noir.css` and blank the preview/export. Built-in
		// `-dark` variants are the opposite: `cuoio-dark` is NOT registered but `cuoio`
		// is, so it falls to the base branch (unchanged) and the render re-expands the
		// `-dark` via `hasTheme(palette + '-dark')`.
		if (opts.isKnownTheme(raw)) {
			palette = raw;
			fromDeck = true;
			if (isDarkVariant) darkTheme = true;
		} else if (opts.isKnownTheme(base)) {
			palette = base;
			fromDeck = true;
			if (isDarkVariant) darkTheme = true;
		}
	}

	// The first-class `color-mode:` key is authoritative when present. `light`/`dark`
	// PIN a side (ignore the site mode); `system` follows the OS and `inherited` follows
	// the host (site) toggle — NEITHER pins here (the engine's section tokens —
	// `color-system` / `color-inherited` — do the CSS work in the preview), so the deck
	// tracks the site mode as its ambient.
	const colorMode = deckColorMode(source);
	if (colorMode) {
		const pinnedDark = colorMode === 'dark';
		const pinnedLight = colorMode === 'light';
		const mode = pinnedDark ? 'dark' : pinnedLight ? 'light' : opts.siteMode;
		return { palette, mode, pinnedDark, pinnedLight, colorMode, fromDeck };
	}

	// No `color-mode:` key: only a `-dark` palette pins a side (its implicit dark).
	const pinnedDark = darkTheme;
	return { palette, mode: pinnedDark ? 'dark' : opts.siteMode, pinnedDark, pinnedLight: false, colorMode: null, fromDeck };
}
