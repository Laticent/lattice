import cssTokensLib from '../../../lib/core/css-tokens.js';
import { STUDIO_ASSETS } from '../../../lib/plugins/assets.generated.mjs';

// theme-font-urls.mjs — where a theme's packaged `url(fonts/…)` points once the CSS text is
// embedded in a preview document (theme-fetch.ts), and the build-time half of that work.
//
// lattice.css is about 560 KB. Tokenizing it on every visit to absolutize its font URLs cost
// the Studio's phone profile measurable startup time (#3644 findings, "Build-prepared base
// font URLs"). So the docs build tokenizes it ONCE (sync-playground-assets.mjs writes
// PREPARED_THEME_FILE with a reserved prefix where each font URL starts), and the page swaps
// the prefix for its own themeBase with a plain string replace. The tokenizer still decides
// which `url(…)` is real, at build time: one in a comment or a string is left alone.

const { rewriteCssUrls } = cssTokensLib;
const BUILD_PREFIX = '/__lattice_theme_font_build__/';
const BUILD_THEME_BASE = BUILD_PREFIX + 'palettes/';

/** The build-prepared copy of lattice.css, staged beside it under `<themeBase>`. */
export const PREPARED_THEME_FILE = 'lattice.font-paths.css';
/** The default deck's whole preview sheet (Cuoio, light, HD, no plugin faces), composed at build time by the
 *  engine's own ThemeStore (sync-playground-assets.mjs) with its font URLs prepared the same way. */
export const PREPARED_PREVIEW_FILE = 'cuoio.preview-default.css';

// A PLUGIN'S FACES (the manifest's `assets.fonts`; lib/plugins/assets.generated.mjs): lattice.css bakes in the math plugin's
// typesetter faces, 20 contiguous, self-delimited `@font-face{…}` rules, and theme-fetch.ts `latticeCssFor` says why the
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
 * Build time: the default deck's preview sheet, composed by the engine's own ThemeStore from exactly what the
 * Studio registers at runtime (the prepared base with every plugin's faces stripped, theme-fetch.ts `latticeCssFor`,
 * and the staged palette), checked to hold only prepared URLs.
 * @param {new () => { add(name: string, css: string): unknown; cssFor(name: string, size?: string): string }} ThemeStore
 * @param {string} preparedBase `prepareThemeFontUrls(lattice-min.css)` @param {string} paletteCss the staged cuoio.css
 */
export function composePreviewSheet(ThemeStore, preparedBase, paletteCss) {
	const store = new ThemeStore();
	store.add('lattice', stripPluginFaces(preparedBase));
	store.add('cuoio', paletteCss);
	const sheet = store.cssFor('cuoio', undefined);
	checkPreparedPreviewUrls(sheet);
	return sheet;
}
