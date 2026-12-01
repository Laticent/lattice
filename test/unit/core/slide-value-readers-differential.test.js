/**
 * Segno P5c, Family A: the two readers that decide which slide-field values reach a REAL inline-style declaration,
 * `cssUrlVerdict` (lib/core/url-scheme.js) and `realDeclValueIsSafe` (lib/core/decl-value-safe.js), held against the
 * one CSS tokenizer (lib/core/css-tokens.js, a copy of @laticent/segno-languages/css).
 *
 * Both stay hand-written, reviewed and kept (design note 2026-10-22-segno-deck-pipeline.md §P5c): each is an anchored
 * refusal, and a token read would accept MORE (a `url(` inside a string, a value the tokenizer reads as harmless), so
 * moving them would loosen a #22 check for no accuracy. What this file proves instead is that they FAIL CLOSED against
 * the tokenizer, which reads CSS the way the browser does:
 *
 *   1. A value `realDeclValueIsSafe` passes cannot leave its declaration: no top-level `;` `{` `}`, no comment, no
 *      string or url left open, no `(` or `[` block left open at the end (each of those swallows or opens the next
 *      declaration in Chromium).
 *   2. A value BOTH readers pass names, in every url the tokenizer reads, only a URL `urlVerdict` allows.
 *      `cssUrlVerdict` alone does not hold this: a `url(` left open at the end of the value is a url token to CSS and
 *      invisible to its pattern. Every caller pairs the two (lib/engine/slides.js, lib/core/placed-picture.mjs), and
 *      `realDeclValueIsSafe` refuses the open block, so the pair is the unit this proves.
 *
 * Each property has a mutant arm: the reader with one guard removed must produce a counterexample, so the property is
 * shown to bite (HARD RULE #34).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { urlVerdict, cssUrlVerdict } = require('../../../lib/core/url-scheme');
const realDeclValueIsSafe = require('../../../lib/core/decl-value-safe');
const { cssTokens, cssUrls } = require('../../../lib/core/css-tokens');
const { prng } = require('../../fixtures/web-ref-fuzz.js');

const PIECES = [
  'url(', 'URL(', 'u\\72l(', ')', '(', '[', ']', '{', '}', '"', "'", ';', ',', ' ', '\n', '\r', '\f', '/*', '*/', '\\',
  'javascript:x', 'https://e.x/a', 'a.png', 'data:image/png,', 'data:text/html,', 'image-set(', 'var(--a)', 'src(',
  'linear-gradient(red,blue)', 'calc(1px + 2px)', '1x', 'center', 'x',
];
const corpus = (seed, count) => {
  const rnd = prng(seed);
  const out = [];
  for (let n = 0; n < count; n++) {
    let v = '';
    const len = 1 + Math.floor(rnd() * 9);
    for (let k = 0; k < len; k++) v += PIECES[Math.floor(rnd() * PIECES.length)];
    out.push(v);
  }
  return out;
};
const VALUES = corpus(0x35c, 60000);

/** Why the value leaves its declaration, as CSS reads it, or '' when it stays inside. */
function escapes(v) {
  const open = [];
  for (const t of cssTokens(v)) {
    if (t.type === '(' || t.type === 'function') open.push(')');
    else if (t.type === '[') open.push(']');
    else if (t.type === ')' || t.type === ']') {
      if (open[open.length - 1] === t.type) open.pop();
    } else if (t.type === 'comment') return 'a comment';
    else if (t.type === '{' || t.type === '}') return `a ${t.type}`;
    else if (t.type === ';' && open.length === 0) return 'a top-level ;';
    else if (t.type === 'string' && (t.to - t.from < 2 || v[t.to - 1] !== v[t.from])) return 'an open string';
    else if (t.type === 'url' && v[t.to - 1] !== ')') return 'an open url';
  }
  return open.length ? `an open ${open[open.length - 1] === ')' ? '(' : '['} block` : '';
}

const declMisses = (safe) => VALUES.filter((v) => safe(v) && escapes(v)).map((v) => [v, escapes(v)]);
const pairMisses = (verdict) =>
  VALUES.filter((v) => verdict(v).ok && realDeclValueIsSafe(v) && cssUrls(v).some((u) => !urlVerdict(u.value).ok));

test('a value realDeclValueIsSafe passes never leaves its declaration, as the tokenizer reads it', () => {
  const misses = declMisses(realDeclValueIsSafe);
  assert.deepEqual(misses.slice(0, 5), [], `${misses.length} values escape`);
  assert.ok(VALUES.filter(realDeclValueIsSafe).length > 5000, 'the corpus reaches the accepting side');
});

test('failing arm: the paren-only balance it replaced lets an open [ block through', () => {
  const parenOnly = (v) => {
    if (!realDeclValueIsSafe(v.replace(/[[\]]/g, ''))) return false;
    let depth = 0;
    for (const c of v) {
      if (c === '(') depth++;
      else if (c === ')' && --depth < 0) return false;
    }
    return depth === 0;
  };
  const misses = declMisses(parenOnly);
  assert.ok(misses.some(([, why]) => why === 'an open [ block'), 'the mutant must leak an open [ block');
});

test('a value both readers pass names only allowed URLs in every url the tokenizer reads', () => {
  const misses = pairMisses(cssUrlVerdict);
  assert.deepEqual(misses.slice(0, 5), [], `${misses.length} values name a refused URL`);
  assert.ok(VALUES.some((v) => cssUrlVerdict(v).ok && realDeclValueIsSafe(v) && cssUrls(v).length), 'the corpus reaches accepted urls');
});

test('failing arm: a url-scheme reader that reads only quoted urls lets javascript: through', () => {
  const quotedOnly = (value) => {
    for (const m of String(value).matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)')\s*\)/gi)) {
      if (!urlVerdict(m[1] ?? m[2]).ok) return { ok: false };
    }
    return { ok: true };
  };
  assert.ok(pairMisses(quotedOnly).length > 0, 'the mutant must pass a refused URL');
});
