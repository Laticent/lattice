/**
 * lib/core/positional-css.mjs — a slide picked by its place in the deck lands on the same slide in every format.
 *
 * THE PROBLEM. A deck's own CSS may pick a slide by position: `section:nth-of-type(3)`, `section:last-child`,
 * `section:not(:first-child)`. The browser answers that from the slides that are siblings in the page it renders, and
 * the formats render different pages: the HTML export holds every shown slide side by side, the PNG export renders each
 * slide on its own (so every slide is the first), and every export leaves hidden slides out (so the slides after one
 * move up). Measured on main before this file: right in HTML, never applied in PNG, and wrong in PDF and HTML once a
 * slide is hidden. A reader view (a Lente lens) drops slides too, so it moved them the same way (#2053).
 *
 * THE FIX. Answer the question once, from the deck as written, and carry the answer on the slide. Each slide-positional
 * pseudo-class in the deck's CSS becomes a class named after the rule (`:nth-of-type(2n+1)` → `.lattice-pos-n2p1`),
 * and the engine stamps each slide with the classes its place earns. A class is the same in every page a slide is
 * rendered into, so every format, every lens and every hidden slide agrees with the deck as written.
 *
 * WHAT A PLACE IS: the slide's position among the deck's rendered top-level sections, as the full deck's HTML counts
 * them (the one format that got it right): hidden slides count, each page a heading split or a pane split makes counts,
 * and a pane's own nested `<section>` never does (it is not a slide). The engine supplies `position` and `total`.
 *
 * WHAT IS A SLIDE IN A SELECTOR: the first compound of a complex selector whose type is `section` (`main > section`,
 * `section.dark`, `:root section`). Its positional pseudo-classes are rewritten, bare or inside `:not()`, `:is()` and
 * `:where()`. A positional pseudo-class anywhere else (`section li:nth-child(2)`) is about something inside a slide and
 * is left alone. `-child` and `-of-type` are one question for slides: slides are the only children of their parent.
 *
 * WHAT IS REFUSED: a shape the rewrite cannot answer exactly is left as written and reported, never guessed: a `+` or
 * `~` after the slide compound (a slide picked by its neighbor), `:nth-*(… of S)`, and a relative `:has(+ …)` /
 * `:has(~ …)` on the slide. The lint names it (S3).
 *
 * Pure, fs-free, isomorphic. Reads CSS on the one tokenizer (lib/core/css-tokens.js, Segno), which the engine already
 * carries.
 * The prefix `lattice-pos-` is reserved.
 */

import { cssTokens } from './css-tokens.js';

export const POS_PREFIX = 'lattice-pos-';

/** The pseudo-classes that ask a slide's place, as `[fromEnd, a, b]` for the fixed ones (`first-child` is `n0p1`). */
const FIXED = {
  'first-child': [[false, 0, 1]],
  'first-of-type': [[false, 0, 1]],
  'last-child': [[true, 0, 1]],
  'last-of-type': [[true, 0, 1]],
  'only-child': [[false, 0, 1], [true, 0, 1]],
  'only-of-type': [[false, 0, 1], [true, 0, 1]],
};
const NTH = { 'nth-child(': false, 'nth-of-type(': false, 'nth-last-child(': true, 'nth-last-of-type(': true };
const WRAPPERS = new Set(['not(', 'is(', 'where(', 'matches(']);

/** `an+b` (CSS Syntax 3 §6) as `[a, b]`, or null when it is not one (or carries `of S`). */
export function readAnB(text) {
  const t = String(text).trim().toLowerCase();
  if (t === 'odd') return [2, 1];
  if (t === 'even') return [2, 0];
  const m = /^([+-]?\d*)n\s*(?:([+-])\s*(\d+))?$/.exec(t);
  if (m) {
    const a = m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : Number(m[1]);
    const b = m[3] ? (m[2] === '-' ? -Number(m[3]) : Number(m[3])) : 0;
    return [a, b];
  }
  if (/^[+-]?\d+$/.test(t)) return [0, Number(t)];
  return null;
}

/** The class one predicate names: `n2p1` for 2n+1 from the start, `l0p1` for the last, `nm1p3` for -n+3. */
export function predicateClass([fromEnd, a, b]) {
  const num = (x) => (x < 0 ? `m${-x}` : String(x));
  return `${POS_PREFIX}${fromEnd ? 'l' : 'n'}${num(a)}${b < 0 ? `m${-b}` : `p${b}`}`;
}

/** Does slide `position` (1-based) of `total` satisfy the predicate? */
export function matches([fromEnd, a, b], position, total) {
  const i = fromEnd ? total + 1 - position : position;
  if (a === 0) return i === b;
  const n = (i - b) / a;
  return Number.isInteger(n) && n >= 0;
}

const NEIGHBOR = 'a slide picked by its neighbor';

/**
 * One complex selector, walked token by token (CSS Syntax 3, on the one tokenizer). It tracks the `(…)` depth, whether
 * the current compound is the slide's (the first whose type is `section`), and the wrapper pseudo-classes open on it
 * (`:not` / `:is` / `:where`), whose argument items speak of the slide only while they hold no combinator.
 */
class SelectorWalk {
  /** @param {string} sel @param {(p: [boolean, number, number]) => string} replace */
  constructor(sel, replace) {
    this.sel = sel;
    this.replace = replace;
    this.toks = cssTokens(sel);
    /** @type {Array<[boolean, number, number]>} */
    this.predicates = [];
    this.out = '';
    this.depth = 0;
    this.compoundStart = true;
    this.inSlide = false;
    this.sawSlide = false;
    /** @type {Array<{ depth: number, plain: boolean }>} */
    this.wraps = [];
    /** @type {string | null} */
    this.refused = null;
  }

  text(t) {
    return t ? this.sel.slice(t.from, t.to) : '';
  }

  isCombinator(t) {
    return !!t && t.type === 'other' && /^[>+~]$/.test(this.text(t).trim());
  }

  isSibling(t) {
    return this.isCombinator(t) && /[+~]/.test(this.text(t));
  }

  get wrap() {
    return this.wraps[this.wraps.length - 1];
  }

  /** Is the token at this depth part of the slide's own compound (directly, or in a plain wrapper item)? */
  get onSlide() {
    if (!this.inSlide) return false;
    if (!this.wraps.length) return this.depth === 0;
    return this.wrap.plain && this.wrap.depth === this.depth;
  }

  run() {
    for (let i = 0; i < this.toks.length && this.refused === null; i++) i = this.step(i);
    return this.refused === null ? { text: this.out, predicates: this.predicates } : { refused: this.refused };
  }

  /** Handle the token at `i`; returns the index of the last token it consumed. */
  step(i) {
    const t = this.toks[i];
    if (t.type === ')') return this.closeParen(i);
    if (this.depth === 0 && (t.type === 'ws' || this.isCombinator(t))) return this.boundary(i);
    this.markWrapperItem(i);
    if (this.compoundStart && this.depth === 0) this.openCompound(t);
    if (t.type === 'function' || t.type === '(') this.openParen(i);
    if (this.onSlide && t.type === ':' && this.toks[i - 1]?.type !== ':') {
      const consumed = this.pseudo(i);
      if (consumed >= 0) return consumed;
    }
    this.out += this.text(t);
    return i;
  }

  closeParen(i) {
    if (this.wraps.length && this.wrap.depth === this.depth) this.wraps.pop();
    this.depth--;
    this.out += this.text(this.toks[i]);
    return i;
  }

  /** Whitespace or a combinator between compounds. A `+` / `~` after the slide is refused. */
  boundary(i) {
    const t = this.toks[i];
    if (this.inSlide && this.isSibling(t)) this.refused = `${NEIGHBOR} (\`${this.text(t).trim()}\`)`;
    // Whitespace before a combinator is not itself a boundary.
    if (!(t.type === 'ws' && this.isCombinator(this.toks[i + 1]))) {
      this.compoundStart = true;
      this.inSlide = false;
    }
    this.out += this.text(t);
    return i;
  }

  /** Inside a wrapper: a combinator, or a space between two parts, makes the item not the slide; a comma starts a new item. */
  markWrapperItem(i) {
    const w = this.wrap;
    if (!w || w.depth !== this.depth) return;
    const t = this.toks[i];
    if (t.type === ',') {
      w.plain = true;
      return;
    }
    if (this.isCombinator(t)) w.plain = false;
    else if (t.type === 'ws' && !this.edgeSpace(i)) w.plain = false;
  }

  /** A space next to the item's own edge (`(`, `,`, `)`) is padding, not a descendant combinator. */
  edgeSpace(i) {
    const next = this.toks[i + 1]?.type;
    const last = this.out.slice(-1);
    return next === ',' || next === ')' || next === undefined || last === '(' || last === ',';
  }

  openCompound(t) {
    this.compoundStart = false;
    if (!this.sawSlide && t.type === 'ident' && this.text(t).toLowerCase() === 'section') {
      this.inSlide = true;
      this.sawSlide = true;
    }
  }

  openParen(i) {
    this.depth++;
    const t = this.toks[i];
    if (!this.inSlide || t.type !== 'function' || this.toks[i - 1]?.type !== ':') return;
    const name = this.text(t).toLowerCase();
    if (WRAPPERS.has(name) && (!this.wraps.length || this.wrap.plain)) this.wraps.push({ depth: this.depth, plain: true });
    else if (name === 'has(' && this.isSibling(this.nextSolid(i + 1))) this.refused = `${NEIGHBOR} (\`:has(+ …)\` or \`:has(~ …)\`)`;
  }

  nextSolid(j) {
    while (j < this.toks.length && this.toks[j].type === 'ws') j++;
    return this.toks[j];
  }

  /** A positional pseudo-class after the `:` at `i`: write its class(es). Returns the last index consumed, or -1. */
  pseudo(i) {
    const n = this.toks[i + 1];
    const name = this.text(n).toLowerCase();
    if (n?.type === 'ident' && FIXED[name]) {
      this.emit(FIXED[name]);
      return i + 1;
    }
    if (n?.type !== 'function' || !(name in NTH)) return -1;
    const { arg, end } = this.argument(i + 2);
    const ab = /\bof\b/i.test(arg) ? null : readAnB(arg);
    if (!ab) {
      this.refused = /\bof\b/i.test(arg) ? `\`:${name}${arg})\` picks among slides that match a selector` : `\`:${name}${arg})\` is not an an+b the rewrite reads`;
      return end;
    }
    this.emit([[NTH[name], ab[0], ab[1]]]);
    return end;
  }

  /** The text of a function's argument from `j`, up to its closing `)`, and that `)`'s index. */
  argument(j) {
    let arg = '';
    for (let d = 1; j < this.toks.length; j++) {
      const t = this.toks[j];
      if (t.type === 'function' || t.type === '(') d++;
      if (t.type === ')' && --d === 0) break;
      arg += this.text(t);
    }
    return { arg, end: j };
  }

  /** @param {Array<[boolean, number, number]>} preds */
  emit(preds) {
    this.predicates.push(...preds);
    this.out += preds.map(this.replace).join('');
  }
}

/**
 * Rewrite one complex selector. Returns `{ text, predicates }`, or `{ refused }` with the reason.
 * @param {string} sel @param {(p: [boolean, number, number]) => string} replace
 */
function rewriteSelector(sel, replace) {
  return new SelectorWalk(sel, replace).run();
}

/**
 * The `[from, to)` of every style rule's selector list that is top level or inside at-rule blocks (`@media { … }`); a
 * rule nested in another style rule speaks of that rule's element and is skipped. A `{` in a string or comment opens
 * nothing (the tokenizer reads those whole).
 * @param {string} css
 */
function stylePreludes(css) {
  const out = [];
  /** @type {string[]} */
  const stack = [];
  let from = 0;
  for (const t of cssTokens(css)) {
    if (t.type === '{') {
      const prelude = css.slice(from, t.from);
      const kind = stack.includes('rule') ? 'nested' : prelude.trimStart().startsWith('@') ? 'at' : 'rule';
      if (kind === 'rule') out.push([from, t.from]);
      stack.push(kind);
      from = t.to;
    } else if (t.type === '}' || t.type === ';') {
      if (t.type === '}') stack.pop();
      from = t.to;
    }
  }
  return out;
}

/** Split a selector list at its top-level commas (none inside `(…)`, `[…]`, strings or comments). */
function selectorParts(prelude) {
  const toks = cssTokens(prelude);
  const parts = [];
  let depth = 0;
  let from = 0;
  for (const t of toks) {
    if (t.type === 'function' || t.type === '(' || t.type === '[') depth++;
    else if (t.type === ')' || t.type === ']') depth--;
    else if (t.type === ',' && depth === 0) {
      parts.push(prelude.slice(from, t.from));
      from = t.to;
    }
  }
  parts.push(prelude.slice(from));
  return parts;
}

// A rule worth reading: it asks a place, or picks a slide by its neighbor.
const POSITIONAL_HINT = /(?:first|last|only)-(?:child|of-type)|nth-|[+~]/i;

/**
 * Rewrite every slide-positional pseudo-class in a stylesheet into the class it names. Only top-level style rules and
 * style rules inside at-rule blocks are read (a rule nested inside another style rule speaks of that rule's element).
 * Idempotent: a rewritten sheet has nothing left to rewrite.
 *
 * `replace` names what a predicate becomes: by default the class the engine stamps (`.lattice-pos-n2p1`). A host that
 * cannot stamp classes passes its own (Export to Marp writes the slides' `id`s, lib/core/bake-splits.js).
 * @param {string} css
 * @param {{ replace?: (p: [boolean, number, number]) => string }} [o]
 * @returns {{ css: string, predicates: Array<[boolean, number, number]>, refused: Array<{ selector: string, why: string }> }}
 */
export function rewritePositional(css, o = {}) {
  const replace = o.replace ?? ((p) => `.${predicateClass(p)}`);
  const s = String(css ?? '');
  /** @type {Array<[boolean, number, number]>} */
  const predicates = [];
  /** @type {Array<{ selector: string, why: string }>} */
  const refused = [];
  if (!POSITIONAL_HINT.test(s) || !/section/i.test(s)) return { css: s, predicates, refused };
  const edits = [];
  for (const [from, to] of stylePreludes(s)) {
    const prelude = s.slice(from, to);
    if (!POSITIONAL_HINT.test(prelude) || !/section/i.test(prelude)) continue;
    const results = selectorParts(prelude).map((x) => rewriteSelector(x, replace));
    const bad = results.find((x) => 'refused' in x);
    if (bad) {
      refused.push({ selector: prelude.trim(), why: /** @type {{ refused: string }} */ (bad).refused });
      continue;
    }
    const done = /** @type {Array<{ text: string, predicates: Array<[boolean, number, number]> }>} */ (results);
    if (!done.some((x) => x.predicates.length)) continue;
    for (const x of done) predicates.push(...x.predicates);
    edits.push([from, to, done.map((x) => x.text).join(',')]);
  }
  let out = s;
  for (const [a, b, t] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + t + out.slice(b);
  return { css: out, predicates: unique(predicates), refused };
}

/** The distinct predicates, in first-seen order. */
function unique(list) {
  const seen = new Set();
  return list.filter((p) => {
    const k = predicateClass(p);
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/** Could this text hold a positional rule about a slide? A cheap gate for a host: a false yes costs one scan, a no
 *  costs nothing. It needs CSS of the deck's own (a `<style>` element or a `style:` key) and a positional pseudo-class
 *  spelled with its colon, so prose that happens to say "month-one" or "first-class" does not trip it. Plain substring
 *  tests, no pattern. */
export function wantsPositional(text) {
  const s = String(text ?? '').toLowerCase();
  if (!s.includes('section') || !(s.includes('<style') || s.includes('style:'))) return false;
  return s.includes(':nth-') || s.includes(':first-') || s.includes(':last-') || s.includes(':only-');
}

/**
 * The classes slide `position` (1-based) of `total` earns from `predicates`, as a space-separated string ('' for none).
 * @param {Array<[boolean, number, number]>} predicates @param {number} position @param {number} total
 */
export function positionClasses(predicates, position, total) {
  return predicates
    .filter((p) => matches(p, position, total))
    .map(predicateClass)
    .join(' ');
}
