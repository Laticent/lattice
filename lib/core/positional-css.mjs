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
 * Pure, fs-free, isomorphic. Reads CSS on the one tokenizer (lib/core/css-tokens.js, Segno) through the one rules
 * reader (lib/core/css-rules.mjs). The prefix `lattice-pos-` is reserved.
 */

import { cssRules } from './css-rules.mjs';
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

const SELECTOR_RULE = (r) => r.at === '';

/**
 * Rewrite one complex selector. Returns `{ text, predicates }`, or `{ refused }` with the reason.
 * @param {string} sel @param {(p: [boolean, number, number]) => string} replace
 */
function rewriteSelector(sel, replace) {
  const toks = cssTokens(sel);
  const text = (t) => sel.slice(t.from, t.to);
  const predicates = [];
  let out = '';
  let depth = 0; // ( ) nesting
  let compoundStart = true;
  let inSlide = false;
  let sawSlide = false;
  // Inside a wrapper on the slide compound, each argument item is a compound of the slide only while it has no combinator.
  /** @type {Array<{ depth: number, plain: boolean, items: Array<{ from: number, plain: boolean }> }>} */
  const wraps = [];
  const isCombinator = (t) => t.type === 'other' && /^[>+~]$/.test(text(t).trim());
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === ')') {
      if (wraps.length && wraps[wraps.length - 1].depth === depth) wraps.pop();
      depth--;
      out += text(t);
      continue;
    }
    if (depth === 0 && (t.type === 'ws' || isCombinator(t))) {
      if (isCombinator(t) && inSlide && /[+~]/.test(text(t))) return { refused: `a slide picked by its neighbor (\`${text(t).trim()}\`)` };
      // ws before a combinator is not itself a boundary
      const next = toks[i + 1];
      if (!(t.type === 'ws' && next && isCombinator(next))) {
        compoundStart = true;
        inSlide = false;
      }
      out += text(t);
      continue;
    }
    if (depth > 0 && wraps.length && (t.type === 'ws' || isCombinator(t))) {
      // A combinator (or a descendant space between two parts) inside a wrapper's item: that item is not the slide.
      const w = wraps[wraps.length - 1];
      if (w.depth === depth && (isCombinator(t) || (toks[i + 1] && toks[i + 1].type !== ',' && toks[i + 1].type !== ')' && out.slice(-1) !== '(' && out.slice(-1) !== ','))) w.plain = false;
    }
    if (t.type === ',' && wraps.length && wraps[wraps.length - 1].depth === depth) wraps[wraps.length - 1].plain = true;
    if (compoundStart && depth === 0) {
      compoundStart = false;
      if (!sawSlide && t.type === 'ident' && text(t).toLowerCase() === 'section') {
        inSlide = true;
        sawSlide = true;
      }
    }
    if (t.type === 'function' || t.type === '(') {
      depth++;
      const name = text(t).toLowerCase();
      if (inSlide && t.type === 'function' && toks[i - 1] && toks[i - 1].type === ':') {
        if (WRAPPERS.has(name) && (!wraps.length || wraps[wraps.length - 1].plain)) {
          wraps.push({ depth, plain: true, items: [] });
        } else if (name === 'has(') {
          // A relative `:has(+ x)` / `:has(~ x)` on the slide asks about its neighbors.
          let j = i + 1;
          while (j < toks.length && toks[j].type === 'ws') j++;
          if (toks[j] && isCombinator(toks[j]) && /[+~]/.test(text(toks[j]))) return { refused: 'a slide picked by its neighbor (`:has(+ …)` or `:has(~ …)`)' };
        }
      }
    }
    const onSlide = inSlide && (!wraps.length || wraps[wraps.length - 1].plain) && (depth === 0 || wraps.length > 0 && wraps[wraps.length - 1].depth === depth);
    if (onSlide && t.type === ':' && toks[i + 1] && !(toks[i - 1] && toks[i - 1].type === ':')) {
      const n = toks[i + 1];
      const name = text(n).toLowerCase();
      if (n.type === 'ident' && FIXED[name]) {
        const preds = FIXED[name];
        predicates.push(...preds);
        out += preds.map(replace).join('');
        i++;
        continue;
      }
      if (n.type === 'function' && name in NTH) {
        let arg = '';
        let j = i + 2;
        for (let d = 1; j < toks.length; j++) {
          if (toks[j].type === 'function' || toks[j].type === '(') d++;
          if (toks[j].type === ')' && --d === 0) break;
          arg += text(toks[j]);
        }
        if (/\bof\b/i.test(arg)) return { refused: `\`:${name}${arg})\` picks among slides that match a selector` };
        const ab = readAnB(arg);
        if (!ab) return { refused: `\`:${name}${arg})\` is not an an+b the rewrite reads` };
        const p = [NTH[name], ab[0], ab[1]];
        predicates.push(p);
        out += replace(p);
        i = j;
        continue;
      }
    }
    out += text(t);
  }
  return { text: out, predicates };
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
  const rules = cssRules(s);
  const edits = [];
  // A style rule nested in another style rule is that rule's; skip it.
  const insideStyle = (r) => rules.some((o) => o !== r && SELECTOR_RULE(o) && o.open < r.from && r.close <= o.close);
  for (const r of rules) {
    if (!SELECTOR_RULE(r) || insideStyle(r)) continue;
    const prelude = s.slice(r.from, r.to);
    if (!POSITIONAL_HINT.test(prelude) || !/section/i.test(prelude)) continue;
    const parts = selectorParts(prelude);
    const results = parts.map((x) => rewriteSelector(x, replace));
    const bad = results.find((x) => 'refused' in x);
    if (bad) {
      refused.push({ selector: prelude.trim(), why: /** @type {{ refused: string }} */ (bad).refused });
      continue;
    }
    const done = /** @type {Array<{ text: string, predicates: Array<[boolean, number, number]> }>} */ (results);
    if (!done.some((x) => x.predicates.length)) continue;
    for (const x of done) predicates.push(...x.predicates);
    edits.push([r.from, r.to, done.map((x) => x.text).join(',')]);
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
