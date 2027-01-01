/**
 * lib/core/resolve-logo.js
 *
 * The deck front-matter `logo:` line names the logo file and styles it on ONE line: the file plus
 * up to one word per axis, in any order (the `image-card:` / `card-tag:` shape), and the editor
 * completes each word:
 *
 *   logo: brand.svg bottom-center         → `logo-bottom-center`        the berth; its band's chrome hides
 *   logo: feybon accent-ink lg           → `logo-accent-ink logo-lg`   a palette blend, larger
 *   logo: title brand ./mark.svg          → `logo-title logo-brand`     the first slide only, original colors
 *
 * Five axes:
 *   placement  the six berths a logo goes in — a corner, or top / bottom center. Explicitly naming
 *              one makes the header, footer or page number in that band stand down (base.modifiers.css).
 *   color      `auto` without a tile is the faint watermark that flips on a dark canvas. A palette role (`accent`
 *              `ink` `muted` `canvas` `inverse`) or a closed blend (`accent-ink` `accent-canvas`
 *              `ink-canvas`, 50/50) paints the mark that color through a per-slide SVG filter, so it
 *              follows light and dark. `brand` keeps the file's own colors, with nothing behind them.
 *   tile       `tile`: the file's own colors, in the middle of a ground it stands out from
 *              (engineering/decisions/2027-01-01-logo-tiles.md). It is what a logo gets when the line says nothing, and it beats
 *              a color word. `bare`: no tile. A color word alone means no tile too (`logoOnTile`).
 *   size       `md` (default) / `sm` / `lg`.
 *   scope      `all` (default) or `title` — the deck's first slide and any `title` slide.
 *
 * The FILE is every word on the line that is not an axis word (`splitLogoValue`), so a path, a URL, a
 * built-in name (`feybon`) or a data URI reads the same with or without words around it. The
 * `logo-finish:` key that once carried the words is retired (lint's `key-renamed` merges it). Per slide, `_class: no-logo` removes the mark; a
 * slide's own word on an axis evicts the deck's word on THAT axis only, like every axis register.
 * The words are class tokens on the section, so both render paths and the runtime read the one
 * register (HARD RULE #1). Replaces `logo-on` / `logo-x` / `logo-y` / `logo-scale`, which lint
 * migrates (`retired-logo-key`).
 */

const { switchOn } = require('./switches');
const { makeRegister } = require('./register-factory');

const BASE = makeRegister('logo', [
  { axis: 'placement', names: ['top-right', 'top-left', 'top-center', 'bottom-left', 'bottom-center', 'bottom-right'], prefix: 'logo-' },
  { axis: 'color', names: ['auto', 'accent', 'ink', 'muted', 'canvas', 'inverse', 'brand', 'accent-ink', 'accent-canvas', 'ink-canvas'], prefix: 'logo-' },
  { axis: 'tile', names: ['tile', 'bare'], prefix: 'logo-' },
  { axis: 'size', names: ['md', 'sm', 'lg'], prefix: 'logo-' },
  { axis: 'scope', names: ['all', 'title'], prefix: 'logo-' },
]);

/** The color words that paint the mark through the tint filter (not `auto`, not `brand`). */
const TINT_TOKENS = Object.freeze(['accent', 'ink', 'muted', 'canvas', 'inverse', 'accent-ink', 'accent-canvas', 'ink-canvas'].map((w) => `logo-${w}`));

/** True when a class list asks for the tint filter. */
const hasLogoTint = (cls) => cls.some((c) => TINT_TOKENS.includes(c));

/** The words that leave a logo without its tile, unless `logo-tile` is there too. */
const UNTILED_LOGO_CLASSES = Object.freeze(['logo-bare', 'logo-brand', ...TINT_TOKENS]);

/** True when the logo stands on its tile: always, unless the words say `bare` or name a color. `tile` beats a color. */
const logoOnTile = (cls) => cls.includes('logo-tile') || !cls.some((c) => UNTILED_LOGO_CLASSES.includes(c));

/** The words `tile` and `bare` were `plate` and `no-plate`. Still words, so the file beside them reads whole; lint renames them. */
const RETIRED_LOGO_WORDS = Object.freeze({ plate: 'tile', 'no-plate': 'bare' });

/** The deck's scope and the slide's, from a final class list: `title` shows the mark only on the
 *  deck's first slide or a `title` slide; `no-logo` hides it and `with-logo` brings it back. */
function logoShownOn(cls, { isFirst, isTitle }) {
  if (!switchOn('logo', cls)) return false;
  if (cls.includes('logo-title') && !isFirst && !isTitle) return false;
  return true;
}

/**
 * A `logo:` value split into its FILE and its axis WORDS. Words sit at the two ENDS of the line, a run
 * before the file and a run after it (any case); everything between is the file, kept exactly as
 * written, so a name with a space or an axis word inside it (`Acme Brand Mark.svg`) reads whole. A
 * name whose FIRST or LAST space-separated part is a word (`Brand Mark.svg`) loses that part; quoting
 * cannot help, because YAML reads a quoted span as the whole value and the Studio quotes the whole
 * line, so lint's `unknown-logo` names that case instead.
 *
 *   splitLogoValue('brand.svg top-left sm') → { file: 'brand.svg', words: ['top-left', 'sm'], others: ['brand.svg'] }
 *
 * `others` is the file's tokens, `rawWords` the words as written and `leading` the count of words
 * before the file, for the linter.
 */
function splitLogoValue(value) {
  if (typeof value !== 'string') return { file: value, words: [], rawWords: [], others: [], leading: 0 };
  const s = value.trim();
  const isWord = (t) => BASE.NAMES.includes(t.toLowerCase()) || Object.hasOwn(RETIRED_LOGO_WORDS, t.toLowerCase());
  // Token spans, so the file keeps its own spacing.
  const spans = [];
  for (let i = 0; i < s.length; ) {
    while (i < s.length && /\s/.test(s[i])) i++;
    const start = i;
    while (i < s.length && !/\s/.test(s[i])) i++;
    if (i > start) spans.push({ text: s.slice(start, i), start, end: i });
  }
  let lo = 0;
  while (lo < spans.length && isWord(spans[lo].text)) lo++;
  let hi = spans.length;
  while (hi > lo && isWord(spans[hi - 1].text)) hi--;
  const middle = spans.slice(lo, hi);
  const rawWords = [...spans.slice(0, lo), ...spans.slice(hi)].map((t) => t.text);
  const words = rawWords.map((t) => t.toLowerCase());
  let file = middle.length ? s.slice(middle[0].start, middle[middle.length - 1].end) : '';
  if (file.length > 1 && (file[0] === '"' || file[0] === "'") && file.endsWith(file[0])) file = file.slice(1, -1);
  return { file, words, rawWords, others: middle.map((t) => t.text), leading: lo };
}

/** A `logo:` value's words alone, as one line the base register parses. */
const wordsOf = (value) => (typeof value === 'string' ? splitLogoValue(value).words.join(' ') : value);

/**
 * The register, reading WORDS only: a word inside the file's name (`Acme Brand Mark.svg`) stamps no
 * class, so the classes and the file agree on where the file is (HARD RULE #1).
 */
const REGISTER = Object.freeze({
  ...BASE,
  parse: (value) => BASE.parse(wordsOf(value)),
  classes: (value) => BASE.classes(wordsOf(value)),
  classesFromFrontMatter: (fm) => BASE.classes(wordsOf(BASE.read(fm) || '')),
});

/** Where a trailing YAML `# comment` starts on a line (a `#` after a space or a tab), or -1. Linear, no regex. */
function commentAt(line) {
  const s = String(line);
  for (let i = 1; i < s.length; i++) if (s[i] === '#' && (s[i - 1] === ' ' || s[i - 1] === '\t')) return i;
  return -1;
}

/** The logo FILE from a `logo:` value (its axis words off), or the value itself when it is not a string. */
const logoFile = (value) => (typeof value === 'string' ? splitLogoValue(value).file : value);

module.exports = { LOGO_REGISTER: REGISTER, TINT_TOKENS, RETIRED_LOGO_WORDS, UNTILED_LOGO_CLASSES, hasLogoTint, logoOnTile, logoShownOn, splitLogoValue, logoFile, commentAt };
