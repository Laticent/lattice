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
const { cssImports } = require('../core/css-tokens.js');

/** The offsets in `css` where a real `@import` rule starts. Cheap on a sheet without the word. */
function realImportStarts(css) {
  const text = String(css ?? '');
  const out = new Set();
  if (text.includes('@import')) for (const r of cssImports(text)) if (text.startsWith('@import', r.from)) out.add(r.from);
  return out;
}

module.exports = { realImportStarts };
