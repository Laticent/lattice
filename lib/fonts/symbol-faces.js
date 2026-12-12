/**
 * lib/fonts/symbol-faces.js — Lattice Symbols, the fallback face for the arrows, math, currency, enclosed numbers and
 * dingbats no text face carries, and Lattice Symbols Mono, its code twin (engineering/typography.md § The symbols
 * fallback).
 *
 * Both sit right after the deck's own face in every engine font stack, before any system font: a glyph our text face
 * lacks then draws from our bytes, never from whatever the build machine has installed, so a PDF comes out the same
 * on every host. Five woff2 slices (tools/build-symbol-font.js): Inter first, cut fuller than the design's text face,
 * then Noto Sans Math and Noto Sans Symbols 2 / Symbols for what Inter lacks, and JetBrains Mono for code. Each carries
 * the `unicode-range` it draws. `dist/lattice.css` declares them all, so a browser fetches only what a page draws; an
 * export inlines only the slices `symbolSlicesFor(text)` names, so a deck with no symbol carries none of the font.
 *
 * Requires only the generated table, so the docs dev server's CommonJS shim can serve it.
 */

const { SYMBOL_FAMILY, SYMBOL_MONO_FAMILY, SYMBOL_SLICES } = require('./glyph-coverage.generated.js');
const { glyphScanText } = require('./glyph-scan-text.js');

/** Code point → the slices that draw it (one per family at most), built once. */
const SLICES_OF = new Map();
for (const { file, range } of SYMBOL_SLICES) {
  for (const r of range.split(',')) {
    const [a, b] = r.trim().slice(2).split('-');
    const lo = Number.parseInt(a, 16);
    for (let cp = lo; cp <= (b ? Number.parseInt(b, 16) : lo); cp++) {
      const list = SLICES_OF.get(cp);
      if (list) list.push(file);
      else SLICES_OF.set(cp, [file]);
    }
  }
}

/**
 * Which slices a text needs: every slice holding one of its code points. A numeric character reference
 * (`&#x2192;`) and a CSS escape (`content:"\2192"`) count as the character they spell, as they do for the emoji slices.
 * One native scan over the code points from U+00B5 up (every slice starts there), so a document of base64 photos
 * costs nothing (glyph-scan-text.js).
 *
 * @param {string} text
 * @returns {string[]}  file stems, in manifest order
 */
function symbolSlicesFor(text) {
  const ref = (m, cp) => (cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m);
  const spelled = glyphScanText(text || '')
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (m, hex, dec) => ref(m, Number.parseInt(hex || dec, hex ? 16 : 10)))
    .replace(/\\([0-9a-f]{1,6})/gi, (m, hex) => ref(m, Number.parseInt(hex, 16)));
  const need = new Set();
  for (const m of spelled.matchAll(/[µ-\u{10FFFF}]/gu)) {
    const files = SLICES_OF.get(m[0].codePointAt(0));
    if (files) for (const f of files) need.add(f);
    if (need.size === SYMBOL_SLICES.length) break;
  }
  return SYMBOL_SLICES.map((s) => s.file).filter((f) => need.has(f));
}

/**
 * One slice's `@font-face` rule, for every writer (the bundle's relative url, an export's data URI), so the family,
 * the `size-adjust` and the range are written in one place.
 *
 * @param {{ family: string, range: string, sizeAdjust?: number }} slice
 * @param {string} src  the `src` value, e.g. `url('fonts/x.woff2') format('woff2')`
 * @param {'swap'|'block'} [display]
 */
function symbolRuleCss(slice, src, display = 'swap') {
  const adjust = slice.sizeAdjust ? `size-adjust:${Math.round(slice.sizeAdjust * 1000) / 10}%;` : '';
  return `@font-face{font-family:'${slice.family}';font-style:normal;font-weight:400;font-display:${display};${adjust}src:${src};unicode-range:${slice.range};}`;
}

/**
 * The `content:` values a stylesheet can draw on THIS document: every rule whose `content` holds a symbol and one of
 * whose selectors names only classes the document's markup carries. The shipped sheet draws ✓ ✗ ◆ before an a11y
 * theme's or a print slide's status chip (`.chart-status::before`); scanning the whole sheet would pull those slices
 * into every deck, and scanning none would leave the chip to the host's fonts. Over-includes on purpose (attribute
 * and ancestor conditions are ignored): a slice too many costs bytes, a slice too few costs the host's glyph.
 *
 * @param {string} css   the stylesheet as the page links it
 * @param {string} html  the document's markup (its slides)
 * @returns {string}  the matching `content` values, one per line, for `symbolSlicesFor`
 */
function sheetGlyphText(css, html) {
  const classes = new Set();
  for (const m of String(html || '').matchAll(/\bclass\s*=\s*["']([^"']*)["']/gi)) for (const c of m[1].split(/\s+/)) if (c) classes.add(c);
  // Comments out, by index (a lazy regex is quadratic on an unclosed one).
  let text = '';
  const src = String(css || '');
  for (let at = 0; at < src.length; ) {
    const open = src.indexOf('/*', at);
    if (open < 0) {
      text += src.slice(at);
      break;
    }
    text += src.slice(at, open);
    const close = src.indexOf('*/', open + 2);
    at = close < 0 ? src.length : close + 2;
  }
  const out = [];
  // Each innermost `prelude { body }`, by index: an at-rule's own brace only moves the prelude's start.
  let from = 0;
  for (let open = text.indexOf('{'); open >= 0; open = text.indexOf('{', from)) {
    const close = text.indexOf('}', open + 1);
    const inner = text.indexOf('{', open + 1);
    if (close < 0) break;
    if (inner >= 0 && inner < close) {
      from = open + 1;
      continue;
    }
    const prelude = text.slice(Math.max(text.lastIndexOf('}', open), text.lastIndexOf('{', open - 1)) + 1, open);
    const body = text.slice(open + 1, close);
    from = close + 1;
    if (!body.includes('content')) continue;
    const values = [...body.matchAll(/content\s*:\s*([^;]*)/g)].map((c) => c[1]).filter((v) => symbolSlicesFor(v).length);
    if (!values.length) continue;
    const drawn = prelude.split(',').some((sel) => [...sel.matchAll(/\.([\w-]+)/g)].every((c) => classes.has(c[1])));
    if (drawn) out.push(...values);
  }
  return out.join('\n');
}

/**
 * THE TEXT AN EXPORT PICKS ITS SYMBOL SLICES FROM, one function for both hosts (HARD RULE #1): the slides, the deck's
 * title and `style:` CSS, and the `content:` values the deck's sheet draws on those slides (`sheetGlyphText`). The CLI
 * (lattice.js) and the Studio's Webpage export (docs/src/components/studio/share-export.ts) both call it. The Studio used
 * to scan the slides and the title only, so a theme that draws a glyph in CSS (an a11y theme's ✓ ✗ before a status chip)
 * shipped the slice from the CLI and not from the Studio, and the two files differed (docs/e2e/player-host-parity.spec.ts,
 * the `a11y` corpus deck).
 *
 * @param {{ slidesHtml: string, title?: string, globalCss?: string, sheetCss?: string, classHtml?: string }} parts
 *   `classHtml`: the markup whose classes select the sheet's rules, when it differs from `slidesHtml` (defaults to it)
 * @returns {string}
 */
function exportSymbolText({ slidesHtml = '', title = '', globalCss = '', sheetCss = '', classHtml = slidesHtml }) {
  return `${slidesHtml}\n${title}\n${globalCss}\n${sheetGlyphText(sheetCss, classHtml)}`;
}

module.exports = { SYMBOL_FAMILY, SYMBOL_MONO_FAMILY, SYMBOL_SLICES, symbolSlicesFor, symbolRuleCss, sheetGlyphText, exportSymbolText };
