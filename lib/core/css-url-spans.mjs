// lib/core/css-url-spans.mjs — the `url(…)` a browser fetches, in a piece of CSS. The slide camera and its draw (whole-draw.mjs) both read CSS with it.

import cssRefReader from './css-ref-reader.js';
import cssTokenReaders from './css-token-readers.js';
// Default import, then destructure: css-tokens.js is CommonJS, and Vite's dev server serves it
// with a `default` export only, so a named import fails to load under `npm run dev`
// (engineering/gotchas/docs-site.md; guarded by docs/src/plugins/vite-cjs-lib-dev.test.ts).
import cssTokensCjs from './css-tokens.js';

const { cssParser: cssRefParser } = cssTokensCjs;

// The renderer's CSS reader (security spine; followups.d/3024): every `url(…)` the camera absolutizes, inlines or swaps is
// one this reads, so it reads a `url(` where the browser does. `u\72l(` is a `url(` (the regex readers this replaced
// missed it, and the picture came out blank), and a `url(` inside a comment or a string is not. Only a VALID url token
// counts: the browser never fetches a bad-url token, so the camera must not inline a picture the slide never showed.
// Made on first use, not at load: the picture-encode worker imports `encodeCanvas` from this file and never reads CSS,
// and a top-level call would keep the parser in its bundle (the checker measured 5.2 KB gzip there).
let cssRefSpans = null;
// The last few sheets read: every slide of a deck hands in the same megabytes of page CSS, and the parser costs tens of ms on it.
const spanMemo = new Map();
const SPAN_MEMO_MAX = 4;

/**
 * The `url(…)` spans of `css` the browser fetches: each `{ from, to, value }` (the target, escapes decoded), outside an
 * attribute selector, as a valid url token; the declaration it is in (`decl`), and whether it is inside a function there.
 * @param {string} css
 * @returns {Array<{ from: number, to: number, value: string, fontFace: boolean, decl: string, inFunction: boolean }>}
 */
export function cssUrlSpans(css) {
	const s = String(css);
	if (!s.includes('(')) return [];
	const hit = spanMemo.get(s);
	if (hit) return hit;
	cssRefSpans ??= cssRefReader.makeCssRefSpans(cssRefParser, cssTokenReaders, { decls: true });
	const spans = cssRefSpans(s).filter((sp) => sp.kind === 'url' && !sp.selector && cssRefReader.isValidUrlToken(s.slice(sp.from, sp.to)));
	// Only a long text is worth keeping: a style attribute is read once, and the memo must not pin megabytes it will not reuse.
	if (s.length > 4096) {
		if (spanMemo.size >= SPAN_MEMO_MAX) spanMemo.delete(spanMemo.keys().next().value);
		spanMemo.set(s, spans);
	}
	return spans;
}
