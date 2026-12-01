/**
 * lib/engine/real-imports.js — where a stylesheet's real `@import` rules start.
 *
 * The engine finds a theme's imports with patterns (`THEME_NAME_IMPORT_RE` in themes.js, `THEME_IMPORT_RE` and
 * `URL_IMPORT_RE` in css.js), and each pattern decides the span it splices, byte for byte. A pattern alone also matched
 * text CSS never reads as a rule: an `@import 'onyx'` inside a string or a url, or after an escaped `\@`. Each caller now
 * keeps only the matches that start where the CSS tokenizer reads an `@import` at-keyword, spelled `@import` exactly as
 * the patterns spell it (Segno P5c). Its own module because themes.js and css.js require each other. No cache: the
 * callers pass a theme's own text, or a composed sheet only after a url-import pattern matched it.
 */
const { cssTokens, cssUnescape } = require('../core/css-tokens.js');

const OPENS = { '(': ')', '[': ']', '{': '}', function: ')' };

/**
 * Each real `@import` rule in `css` spelled `@import` exactly, as a map from its start to just past the top-level `;`
 * that ends it, or to null when none does. A `;` inside a string or a `(` block does not end it, so
 * `@import url(a) supports(content:";");` is one rule (a `[^;]*;` pattern cut it there; the #3746 red team, round 2).
 * Cheap on a sheet without the word.
 */
function realImportSpans(css) {
  const text = String(css ?? '');
  const out = new Map();
  if (!text.includes('@import')) return out;
  const toks = cssTokens(text);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type !== 'at' || cssUnescape(text.slice(t.from + 1, t.to)).toLowerCase() !== 'import') continue;
    const stack = [];
    let j = i + 1;
    for (; j < toks.length; j++) {
      const type = toks[j].type;
      // At the top level a `;` ends the rule, and a `{` or `}` cuts it: tested before a `{` could open a block.
      if (!stack.length && (type === ';' || type === '{' || type === '}')) break;
      if (OPENS[type]) stack.push(OPENS[type]);
      else if (stack.length && type === stack[stack.length - 1]) stack.pop();
    }
    // A rule cut by a `{`, a `}` or the end of the sheet (an unclosed `(`) has no end: CSS drops it, and hoisting it
    // carried the rest of the sheet to the top (the #3746 red team, round 3). Theme-name resolution still reads it.
    if (text.startsWith('@import', t.from)) out.set(t.from, j < toks.length && toks[j].type === ';' ? toks[j].to : null);
    i = j - 1;
  }
  return out;
}

/** The offsets in `css` where a real `@import` rule starts. */
const realImportStarts = (css) => new Set(realImportSpans(css).keys());

module.exports = { realImportStarts, realImportSpans };
