/**
 * lib/core/sanitize-diagram-svg.mjs
 *
 * The DIAGRAM profile of the slide sanitizer (HARD RULE #22, both channels). A Mermaid figure drawn in a
 * sandboxed draw frame (lib/packages/draw-frame-core.mjs) comes back to the page that embeds the preview as TEXT, and
 * that text is untrusted: the frame ran a library over an author's definition, so whatever the frame says is
 * a claim, not a fact. The slide sanitizer (`sanitize-slide-html.mjs`) cannot take it, because it forbids exactly what
 * every Mermaid figure is made of: a `<style>` (the diagram's own scoped sheet) and a `<foreignObject>` (every HTML label).
 *
 * This profile admits those two and nothing wider:
 *
 *   MARKUP      DOMPurify's svg, svgFilters and html profiles, plus `foreignObject` as an HTML integration point.
 *               `script`, `iframe`, `object`, `embed`, `form`, `input`, `base`, `link`, `meta` stay barred, as do
 *               `srcdoc` and every `on*` handler (DOMPurify's own rule).
 *   STYLESHEET  each `<style>` that survives is rewritten by `sanitizeStyleText` (a `</style` inside it would end the element
 *               and the rest would parse as markup), and a sheet that fetches (an `@import`, a `url()` off the device, or a
 *               function that fetches a string) is dropped whole (a diagram's sheet has no use for a fetch).
 *
 * It is the same shape as `createSlideSanitizer`: a factory over an injected DOMPurify and a `window`, configured once.
 */

import cssTokens from './css-tokens.js';
import { FORBID_ATTR, FORBID_TAGS, STYLE_SCRIPT_RE } from './sanitize-slide-html.mjs';
import sanitizeStyleText from './sanitize-style-text.mjs';

// The slide profile bars `style`; this one needs it, so it is lifted out of the bar and every other tag stays barred.
export const DIAGRAM_FORBID_TAGS = FORBID_TAGS.filter((t) => t !== 'style');
export const DIAGRAM_ADD_ATTR = ['dominant-baseline', 'vector-effect', 'target'];

/** CSS escapes decoded (`@\69mport` is the `@import` a browser reads). Used only to catch a hostile spelling; see `diagramStyleText`. */
const unescapeCss = (css) =>
	css.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gis, (_m, hex, ch) => (hex ? String.fromCodePoint(Math.min(Number.parseInt(hex, 16) || 0xfffd, 0x10ffff)) : ch));

const countImports = (css) => (css.match(/@import\b/gi) || []).length;

// The functions and rule that take a fetch target from a bare string, read on the decoded text. A diagram's own sheet uses
// none of them, so their presence alone refuses it, whatever the target looks like.
const STRING_FETCH = /(?:image-set|image|cross-fade|src)\s*\(|@font-face/i;
/** A `url()` target that stays on the device: a same-document fragment or an inline data: URI. */
const onDevice = (value) => {
	const v = String(value).trim().toLowerCase();
	return v.startsWith('#') || v.startsWith('data:');
};

/**
 * A diagram sheet with its fetches removed and its terminator neutralized.
 *
 * Every literal `@import` is cut out of the sheet, again and again until none is left: cutting one joins the text on
 * either side, and `@im@import x;port url(…);` joined into a live `@import url(…);` that Chromium fetched (Segno P5c).
 * An `@import` that still reads once the CSS escapes are decoded (`@\69mport`, or one a cut spliced together) is
 * hostile, since a diagram's own sheet never writes one, and the WHOLE SHEET is dropped: the decoded text is never put
 * out, because a decoded backslash can form a new live escape (`\5c 69mport` becomes `\69mport`). A browser reads
 * CRLF, CR and form feed as one newline before it reads an escape, so the check does too.
 * test/unit/core/diagram-style-text-differential.test.js holds the result to the CSS tokenizer: no `@import` survives.
 */
export function diagramStyleText(css) {
	let text = String(css ?? '').replace(/\r\n?|\f/g, '\n');
	// Each pass removes at least the seven characters of `@import`, so the loop ends.
	while (countImports(text)) text = text.replace(/@import\b[^;]*;?/gi, '');
	const plain = unescapeCss(text);
	if (countImports(plain)) return '';
	// A url() that leaves the device is a fetch too, and a diagram's own sheet names none: Mermaid writes its markers and
	// gradients as `url(#id)`. A remote one in a label's class fetched in Chromium (Segno P5c, the red team), so the
	// sheet is dropped, the same answer as a hostile `@import`. The url tokens are the CSS tokenizer's, escapes decoded.
	if (STRING_FETCH.test(plain) || cssTokens.cssUrls(text).some((u) => !onDevice(u.value))) return '';
	// A malformed unquoted url() is dropped whatever it names: Chromium and the spec read what follows one differently,
	// and `url(#")")` kept a later remote url() live in Chromium past the check above (the #3729 checker).
	if (cssTokens.cssBadUrls(text).length) return '';
	return sanitizeStyleText(text);
}

/**
 * @param {(win: any) => any} DOMPurifyFactory  the `dompurify` default export
 * @param {any} win                             a DOM `window` (real or jsdom)
 * @returns {(svg: string) => string}
 */
export function createDiagramSanitizer(DOMPurifyFactory, win) {
	const dp = DOMPurifyFactory(win);
	dp.addHook('uponSanitizeAttribute', (_node, data) => {
		if (data.attrName === 'style' && STYLE_SCRIPT_RE.test(data.attrValue)) data.keepAttr = false;
		// A link may open a new tab and nowhere else: `_top` would navigate the page that holds the preview.
		if (data.attrName === 'target' && data.attrValue !== '_blank') data.keepAttr = false;
	});
	dp.addHook('afterSanitizeElements', (node) => {
		if (node && node.nodeType === 1 && String(node.localName || '').toLowerCase() === 'style') node.textContent = diagramStyleText(node.textContent);
	});
	dp.setConfig({
		USE_PROFILES: { svg: true, svgFilters: true, html: true },
		ADD_TAGS: ['foreignObject', 'style'],
		HTML_INTEGRATION_POINTS: { foreignobject: true },
		FORBID_TAGS: DIAGRAM_FORBID_TAGS,
		FORBID_ATTR,
		ADD_ATTR: DIAGRAM_ADD_ATTR,
	});
	return (svg) => (!svg ? svg : dp.sanitize(String(svg)));
}
