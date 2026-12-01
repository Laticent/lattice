/**
 * lib/engine/real-imports.js — where a stylesheet's real `@import` rules start.
 *
 * The engine finds a theme's imports with patterns (`THEME_NAME_IMPORT_RE` in themes.js, `THEME_IMPORT_RE` and
 * `URL_IMPORT_RE` in css.js), and each pattern decides the span it splices, byte for byte. A pattern alone also matched
 * text CSS never reads as a rule: an `@import 'onyx'` inside a string or a url, or after an escaped `\@`. Each caller now
 * keeps only the matches that start where the CSS tokenizer reads an `@import` at-keyword, spelled `@import` exactly as
 * the patterns spell it (Segno P5c). Its own module because themes.js and css.js require each other.
 */
const { cssImports } = require('../core/css-tokens.js');

// The same few sheets come back on every compose (the composed base, a deck's theme), and reading one is a tokenizer pass
// over megabytes, so the last few answers are kept. The answer depends only on the text, so the text is the key.
const CACHE_MAX = 4;
const cache = new Map();

/** The offsets in `css` where a real `@import` rule starts. */
function realImportStarts(css) {
  const text = String(css ?? '');
  const hit = cache.get(text);
  if (hit) return hit;
  const out = new Set();
  // Cheap before the tokenizer: a sheet without the word has no import to find.
  if (text.includes('@import')) for (const r of cssImports(text)) if (text.startsWith('@import', r.from)) out.add(r.from);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(text, out);
  return out;
}

module.exports = { realImportStarts };
