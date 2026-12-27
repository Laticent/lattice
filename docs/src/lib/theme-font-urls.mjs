import cssTokensLib from '../../../lib/core/css-tokens.js';
import { THEME_EDGES } from '../../../lib/palette/edges.generated.mjs';
import { STUDIO_ASSETS } from '../../../lib/plugins/assets.generated.mjs';

// theme-font-urls.mjs — where a theme's packaged `url(fonts/…)` points once the CSS text is
// embedded in a preview document (theme-fetch.ts), and the build-time half of that work.
//
// feybon.css is about 560 KB. Tokenizing it on every visit to absolutize its font URLs cost
// the Studio's phone profile measurable startup time (#3644 findings, "Build-prepared base
// font URLs"). So the docs build tokenizes it ONCE (sync-playground-assets.mjs writes
// PREPARED_THEME_FILE with a reserved prefix where each font URL starts), and the page swaps
// the prefix for its own themeBase with a plain string replace. The tokenizer still decides
// which `url(…)` is real, at build time: one in a comment or a string is left alone.

const { rewriteCssUrls } = cssTokensLib;
const BUILD_PREFIX = '/__feybon_theme_font_build__/';
const BUILD_THEME_BASE = BUILD_PREFIX + 'palettes/';

/** The build-prepared copy of feybon.css, staged beside it under `<themeBase>`. */
export const PREPARED_THEME_FILE = 'feybon.font-paths.css';
/** The default deck's whole preview sheet (Cuoio, light, HD, no plugin faces), composed at build time by the
 *  engine's own ThemeStore (sync-playground-assets.mjs) with its font URLs prepared the same way. */
export const PREPARED_PREVIEW_FILE = 'cuoio.preview-default.css';
/** The palette `PREPARED_PREVIEW_FILE` is composed for. */
export const PREPARED_PREVIEW_PALETTE = 'cuoio';

// EVERY OTHER SHIPPED PALETTE'S SHEET is the Cuoio sheet with a different end: the base packs to the same 1.5 MB in each,
// and the palette's own rules follow it. So the build stages only that end (about 8 KB, `previewTailFile`), and the page
// joins it to the head of the Cuoio sheet it has already loaded (preview-sheet.ts). One whole sheet per palette would add
// about 165 KB gzipped each; a tail adds about 2.
const parents = new Set(Object.values(THEME_EDGES));
/** The shipped palettes with a prepared preview sheet: all but the `-dark` twins, which the engine serves from their palette's sheet. */
export const PREPARED_PALETTES = Object.freeze([...new Set([...Object.keys(THEME_EDGES), ...parents])].filter((n) => !n.endsWith('-dark')).sort());
/** Does `palette` have a prepared preview sheet? @param {string} palette */
export const hasPreparedSheet = (palette) => PREPARED_PALETTES.includes(palette);
/** The theme a prepared `palette` renders `mode` with: its `-dark` twin where one ships. @param {string} palette @param {'light' | 'dark'} mode */
export const preparedThemeFor = (palette, mode) => (mode === 'dark' && Object.hasOwn(THEME_EDGES, `${palette}-dark`) ? `${palette}-dark` : palette);
/** The end of `palette`'s preview sheet, staged beside `PREPARED_PREVIEW_FILE`. @param {string} palette */
export const previewTailFile = (palette) => `${palette}.preview-tail.css`;
const TAIL_HEAD = /^\/\*@fey-tail (\d+)\*\/\n/;
/**
 * Page time: `palette`'s whole preview sheet, from the Cuoio sheet and the palette's tail file. The tail's first line says
 * how many characters of Cuoio's own end to drop; neither end holds a font URL, so the count is the same before and after
 * `materializeThemeFontUrls`. Throws on a file that is not a tail.
 * @param {string} sheet @param {string} tail
 */
export function joinPreviewTail(sheet, tail) {
	const m = TAIL_HEAD.exec(tail);
	if (!m) throw Error('not a preview tail');
	return sheet.slice(0, sheet.length - Number(m[1])) + tail.slice(m[0].length);
}

// A PLUGIN'S FACES (the manifest's `assets.fonts`; lib/plugins/assets.generated.mjs): feybon.css bakes in the math plugin's
// typesetter faces, 20 contiguous, self-delimited `@font-face{…}` rules, and theme-fetch.ts `feybonCssFor` says why the
// preview drops them until a deck uses the plugin. Each plugin's faces are the rules that name its font files' shared
// prefix (`faces`), so this file names no plugin. The `}` bounds each match to its own rule.
const FACED = STUDIO_ASSETS.filter((a) => a.fonts && a.faces);
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FACE_RES = new Map(FACED.map((a) => [a.plugin, new RegExp(`@font-face\\{[^}]*${escapeRe(a.faces)}[^}]*\\}`, 'g')]));
/** The plugins whose fonts a theme sheet may carry. */
export const FACED_PLUGINS = Object.freeze(FACED.map((a) => a.plugin));
/**
 * `css` without the faces of every plugin not in `keep`.
 * @param {string} css @param {readonly string[]} [keep]
 */
export const stripPluginFaces = (css, keep = []) => FACED.reduce((out, a) => (keep.includes(a.plugin) ? out : out.replace(FACE_RES.get(a.plugin), '')), css);

/**
 * Resolve a theme's packaged font URLs against `themeBase`. Text faces are staged under
 * `<themeBase>fonts/`; a plugin's under its own staged directory beside `palettes/` (the math plugin's `katex/fonts/`, #876).
 * @param {string} css @param {string} themeBase
 */
export function rewriteThemeFontUrls(css, themeBase) {
	// A base that does not end in `palettes/` has no sibling to point at: its plugin faces resolve under it, wrong but
	// absolute (theme-fetch.test.ts pins that degradation).
	const pluginDir = (a) => (/palettes\/$/.test(themeBase) ? themeBase.replace(/palettes\/$/, a.fonts) : themeBase);
	return rewriteCssUrls(css, (raw) => {
		if (!raw.startsWith('fonts/')) return undefined;
		const owner = FACED.find((a) => raw.startsWith(`fonts/${a.faces}`));
		return owner ? pluginDir(owner) + raw.slice('fonts/'.length) : themeBase + raw;
	});
}

/** Build time: the same rewrite against a reserved prefix the page later replaces. @param {string} css */
export function prepareThemeFontUrls(css) {
	if (css.includes(BUILD_PREFIX)) throw new Error('theme-font-urls: the theme CSS already contains the reserved font path prefix');
	const prepared = rewriteThemeFontUrls(css, BUILD_THEME_BASE);
	if (!prepared.includes(BUILD_PREFIX)) throw new Error('theme-font-urls: the base theme has no font URLs to prepare');
	return prepared;
}

/** Page time: put `themeBase` where the build left its prefix. Equal to `rewriteThemeFontUrls(original, themeBase)`. @param {string} css @param {string} themeBase */
export function materializeThemeFontUrls(css, themeBase) {
	if (!css.includes(BUILD_PREFIX) || !themeBase.endsWith('palettes/')) throw Error('unprepared');
	// The prefix stands for themeBase's parent: `palettes/` and each plugin's font directory follow it as written.
	return css.replaceAll(BUILD_PREFIX, () => themeBase.replace(/palettes\/$/, ''));
}

/** Build time: the composed preview sheet may hold only prepared font URLs, data: URIs and fragments; any other
 *  relative URL would resolve against the wrong document once the sheet is embedded. @param {string} css */
export function checkPreparedPreviewUrls(css) {
	rewriteCssUrls(css, (_raw, { value }) => {
		if (value && !value.startsWith(BUILD_PREFIX) && !/^(?:data:|#)/i.test(value)) {
			throw new Error(`theme-font-urls: unprepared URL ${value} in the default preview sheet`);
		}
		return undefined;
	});
}

/**
 * Build time: every shipped palette's preview sheet, composed by the engine's own ThemeStore from exactly what the
 * Studio registers at runtime (the prepared base with every plugin's faces stripped, theme-fetch.ts `feybonCssFor`,
 * and the staged palettes). `sheet` is Cuoio's, whole and checked to hold only prepared URLs; `tails` holds the tail file
 * of each other palette. Throws when a palette's sheet is not the shared head plus its tail, so a palette that stops
 * fitting (a font `@import` of its own, a font URL) fails the build rather than previewing wrong.
 * @param {new () => { add(name: string, css: string): unknown; cssFor(name: string, size?: string): string }} ThemeStore
 * @param {string} preparedBase `prepareThemeFontUrls(feybon-min.css)` @param {(palette: string) => string} paletteCss the staged `<palette>.css`
 * @returns {{ sheet: string, tails: Map<string, string> }}
 */
export function composePreviewSheets(ThemeStore, preparedBase, paletteCss) {
	const store = new ThemeStore();
	store.add('feybon', stripPluginFaces(preparedBase));
	for (const name of PREPARED_PALETTES) store.add(name, paletteCss(name));
	const sheet = store.cssFor(PREPARED_PREVIEW_PALETTE, undefined);
	checkPreparedPreviewUrls(sheet);
	// The shared head ends where the palettes first differ. A multi-level palette (the a11y set) leaves extra blank lines
	// where each `@import` was, so sheets are compared with runs of newlines read as one, as single-slide-render.ts
	// `splitModeRule` reads them: they are the same CSS.
	const squash = (/** @type {string} */ css) => css.replace(/(?<!\\)\n{2,}/g, '\n');
	const mine = squash(sheet);
	const others = PREPARED_PALETTES.filter((n) => n !== PREPARED_PREVIEW_PALETTE).map((n) => ({ name: n, css: squash(store.cssFor(n, undefined)) }));
	let head = mine.length;
	for (const { css } of others) {
		let i = 0;
		while (i < head && css.charCodeAt(i) === mine.charCodeAt(i)) i++;
		head = i;
	}
	// …and back to the end of a rule, so both halves are whole CSS.
	head = mine.lastIndexOf('}', head - 1) + 1;
	// Cuoio's own end as the staged sheet writes it, blank lines and all: found by its first rule, then checked.
	const own = sheet.slice(sheet.lastIndexOf(mine.slice(head, mine.indexOf(';', head))));
	if (own.length > MAX_TAIL || squash(own) !== mine.slice(head)) throw new Error('theme-font-urls: the palettes no longer share one preview base');
	const tails = new Map();
	for (const { name, css } of others) {
		const end = css.slice(head);
		checkPreparedPreviewUrls(end);
		if (end.length > MAX_TAIL || end.includes(BUILD_PREFIX) || own.includes(BUILD_PREFIX)) throw new Error(`theme-font-urls: ${name}'s preview sheet does not fit the shared base`);
		const tail = `/*@fey-tail ${own.length}*/\n${end}`;
		if (squash(joinPreviewTail(sheet, tail)) !== css) throw new Error(`theme-font-urls: ${name}'s joined preview sheet is not the one the engine composes`);
		tails.set(name, tail);
	}
	return { sheet, tails };
}
// Far above the largest tail (about 33 KB, the a11y palettes): past it, a tail is really a second copy of the base.
const MAX_TAIL = 100_000;
