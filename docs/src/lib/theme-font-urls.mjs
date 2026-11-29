import cssTokensLib from '../../../lib/core/css-tokens.js';

const { rewriteCssUrls } = cssTokensLib;
const BUILD_PREFIX = '/__lattice_theme_font_build__/';
const BUILD_THEME_BASE = BUILD_PREFIX + 'themes/';
const BUILD_KATEX_BASE = BUILD_PREFIX + 'katex/fonts/';
export const PREPARED_THEME_FILE = 'lattice.font-paths.css';
export const PREPARED_PREVIEW_FILE = 'cuoio.preview-default.css';
export const stripKatexFaces = (/** @type {string} */ css) => css.replace(/@font-face\{[^}]*KaTeX_[^}]*\}/g, '');

/**
 * Resolve a theme’s packaged font URLs before the engine embeds the sheet. Preview font
 * assets are staged under themes/fonts, with KaTeX fonts under the adjacent katex/fonts.
 * The canonical tokenizer leaves URL-like text in strings and comments alone.
 * @param {string} css @param {string} themeBase
 */
export function rewriteThemeFontUrls(css, themeBase) {
	const katexBase = themeBase.replace(/themes\/$/, 'katex/fonts/');
	return rewriteCssUrls(css, (raw) => (raw.startsWith('fonts/KaTeX_') ? katexBase + raw.slice('fonts/'.length) : raw.startsWith('fonts/') ? themeBase + raw : undefined));
}

/** @param {string} css */
export function prepareThemeFontUrls(css) {
	if (css.includes(BUILD_PREFIX)) throw new Error('The theme CSS contains the reserved font path prefix');
	const prepared = rewriteThemeFontUrls(css, BUILD_THEME_BASE);
	if (!prepared.includes(BUILD_PREFIX)) throw new Error('The base theme has no font URLs to prepare');
	return prepared;
}

/** @param {string} css @param {string} themeBase */
export function materializeThemeFontUrls(css, themeBase) {
	if (!css.includes(BUILD_PREFIX)) throw new Error('Missing prepared font URLs');
	const katexBase = themeBase.replace(/themes\/$/, 'katex/fonts/');
	return css.replaceAll(BUILD_THEME_BASE, () => themeBase).replaceAll(BUILD_KATEX_BASE, () => katexBase);
}

/** The prepared preview may only contain stable URLs or the build's font tokens. */
export function checkPreparedPreviewUrls(/** @type {string} */ css) {
	rewriteCssUrls(css, (_raw, { value }) => {
		if (value && !value.startsWith(BUILD_THEME_BASE) && !/^(?:data:|#)/i.test(value)) {
			throw new Error('Unprepared URL in the default built-in preview stylesheet');
		}
	});
}
