import cssTokensLib from '../../../lib/core/css-tokens.js';
import packedBase from '../../../lib/engine/packed-base.js';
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
/**
 * Every build-prepared sheet, by the name the engine registers it under: the base as written, and the base already packed
 * (lib/engine/css.js `packBase`), which the live preview composes from. `packed` is the options to pack it with.
 * @type {Readonly<Record<string, { file: string, packed?: { panes?: boolean } }>>}
 */
export const PREPARED_SHEETS = Object.freeze({
	feybon: { file: PREPARED_THEME_FILE },
	[packedBase.PACKED_BASE]: { file: 'feybon.packed.css', packed: {} },
	[packedBase.PACKED_PANE_BASE]: { file: 'feybon.packed-panes.css', packed: { panes: true } },
});
/** The newcomer bake's whole sheet (`composePreviewSheet`), its font URLs prepared the same way. */
export const PREPARED_PREVIEW_FILE = 'cuoio.preview-default.css';

// A PLUGIN'S FACES (the manifest's `assets.fonts`; lib/plugins/assets.generated.mjs): feybon.css bakes in the math plugin's
// typesetter faces, 20 contiguous, self-delimited `@font-face{…}` rules, and theme-fetch.ts `withFaces` says why the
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

/**
 * `css` with each URL under `themeBase`'s parent made absolute against `documentBase`: where the sheet is served from a
 * `blob:` URL, a path has nothing to resolve against. Those are the only relative URLs a composed sheet holds (`checkPreparedUrls`
 * for the base, `theme-fetch.test.ts` for the palettes), so this needs no pass of the tokenizer.
 * @param {string} css @param {string} themeBase @param {string} documentBase
 */
export function absoluteThemeUrls(css, themeBase, documentBase) {
	const root = themeBase.replace(/palettes\/$/, '');
	const absolute = new URL(root, documentBase).href;
	if (root === absolute) return css;
	// A shorter root would match text that is not under it. The caller then inlines the sheet, which resolves by itself.
	if (!/^\/[^/]/.test(root)) throw Error(`theme base ${themeBase} is not an absolute path`);
	return ['(', '("', "('"].reduce((out, open) => out.replaceAll(open + root, () => open + absolute), css);
}

/**
 * Build time: the prepared base packed, checked to hold only prepared URLs. It keeps every plugin's faces; the page takes
 * them out as it does from the base as written (theme-fetch.ts `withFaces`).
 * @param {{ packBase(css: string, opts: object): string, EVERY_PANE: string }} engineCss lib/engine/css.js
 * @param {string} preparedBase @param {{ panes?: boolean }} packed
 */
export function preparePackedBase({ packBase, EVERY_PANE }, preparedBase, { panes = false }) {
	const css = packBase(preparedBase, { panes: panes ? EVERY_PANE : null });
	checkPreparedUrls(css);
	return css;
}

/** Build time: a composed preview sheet may hold only prepared font URLs, data: URIs and fragments; any other
 *  relative URL would resolve against the wrong document once the sheet is embedded. @param {string} css */
function checkPreparedUrls(css) {
	rewriteCssUrls(css, (_raw, { value }) => {
		if (value && !value.startsWith(BUILD_PREFIX) && !/^(?:data:|#)/i.test(value)) {
			throw new Error(`theme-font-urls: unprepared URL ${value} in a prepared preview sheet`);
		}
		return undefined;
	});
}

/**
 * Build time: the newcomer bake's sheet, which is the one the page composes for the welcome deck in Cuoio, light. That deck holds
 * a pane slide, so it is the pane sheet (`cssFor`, `live: 'panes'`). Composed by the engine's own ThemeStore from exactly what the
 * Studio registers at runtime (the prepared base with every plugin's faces stripped, theme-fetch.ts `withFaces`,
 * and the staged palette), checked to hold only prepared URLs.
 * @param {new () => { add(name: string, css: string): unknown; cssFor(name: string, size?: string, scope?: object): string }} ThemeStore
 * @param {string} preparedBase `prepareThemeFontUrls(feybon-min.css)` @param {string} paletteCss the staged cuoio.css
 */
export function composePreviewSheet(ThemeStore, preparedBase, paletteCss) {
	const store = new ThemeStore();
	store.add('feybon', stripPluginFaces(preparedBase));
	store.add('cuoio', paletteCss);
	const sheet = store.cssFor('cuoio', undefined, { live: 'panes' });
	checkPreparedUrls(sheet);
	return sheet;
}
