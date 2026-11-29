import cssTokensLib from '../../../lib/core/css-tokens.js';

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
const BUILD_THEME_BASE = BUILD_PREFIX + 'themes/';
const BUILD_KATEX_BASE = BUILD_PREFIX + 'katex/fonts/';

/** The build-prepared copy of lattice.css, staged beside it under `<themeBase>`. */
export const PREPARED_THEME_FILE = 'lattice.font-paths.css';

// lattice.css bakes in KaTeX's 20 contiguous, self-delimited `@font-face{…}` rules
// (theme-fetch.ts `latticeCssFor` says why the preview drops them until math appears).
const KATEX_FACE_RE = /@font-face\{[^}]*KaTeX_[^}]*\}/g;
/** @param {string} css */
export const stripKatexFaces = (css) => css.replace(KATEX_FACE_RE, '');

/**
 * Resolve a theme's packaged font URLs against `themeBase`. Text faces are staged under
 * `<themeBase>fonts/`; KaTeX's under the sibling `katex/fonts/` (#876).
 * @param {string} css @param {string} themeBase
 */
export function rewriteThemeFontUrls(css, themeBase) {
	const katexBase = themeBase.replace(/themes\/$/, 'katex/fonts/');
	return rewriteCssUrls(css, (raw) => (raw.startsWith('fonts/KaTeX_') ? katexBase + raw.slice('fonts/'.length) : raw.startsWith('fonts/') ? themeBase + raw : undefined));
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
	if (!css.includes(BUILD_PREFIX)) throw new Error('theme-font-urls: missing prepared font URLs');
	const katexBase = themeBase.replace(/themes\/$/, 'katex/fonts/');
	return css.replaceAll(BUILD_KATEX_BASE, () => katexBase).replaceAll(BUILD_THEME_BASE, () => themeBase);
}
