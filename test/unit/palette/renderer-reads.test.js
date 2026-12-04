/**
 * Unit: the renderers READ the theme's colors; they do not compute them (token system T5, #3562;
 * engineering/decisions/2026-11-27-token-system-1-0.md §8.1, "two owners, no math").
 *
 * The chart family, sparks and icons stylesheets may not mix, derive or re-light a color, with one kind of exception
 * the design keeps: a SEE-THROUGH WASH (`color-mix(in srgb, X N%, transparent)`), which is X at an opacity over
 * whatever is under it, not a new color. Everything else is either a read of a theme token (or of the family's own
 * fixed fallback colors) or a line in LEDGER below, each with the reason it is still computed and what settles it.
 *
 * A RATCHET, both ways: a new formula outside the ledger fails, and a ledger line whose formula is gone fails too,
 * so the ledger only shrinks. The generated finish layer (chart-family.styles.generated.css) is out of this file's
 * scope until the owner rules on whether etch and tone are computed by design (asked 2026-12-03).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '../../..');
const FAMILY = path.join(ROOT, 'lib/plugins/chart-family');
const FILES = [
  path.join(FAMILY, 'chart-family.styles.css'),
  ...fs.readdirSync(path.join(FAMILY, 'kinds')).flatMap((k) => {
    const f = path.join(FAMILY, 'kinds', k, `${k}.styles.css`);
    return fs.existsSync(f) ? [f] : [];
  }),
  path.join(ROOT, 'lib/plugins/sparks/sparks.styles.css'),
  path.join(ROOT, 'lib/plugins/icons/icons.styles.css'),
];

/** file (relative) -> the number of computed colors it may still hold, and why. */
const LEDGER = {
  'lib/plugins/chart-family/kinds/journey/journey.styles.css': {
    count: 6,
    why: 'the heatmap and weighted variants\' task tints and the vertical variant\'s status tints: opaque mixes (of the ' +
      'theme\'s own ramp and status colors) because the office export rasterizes a box with a see-through layer (T5 ' +
      'measured both variants going out as pictures). An opaque curated tint tier settles it.',
  },
  'lib/plugins/chart-family/kinds/kanban/kanban.styles.css': {
    count: 18,
    why: 'every card and column fill and border: the office export lifts a box into a native shape only when its fill ' +
      'is opaque, and the theme\'s pale status tier (--pass-bg …) is a see-through wash; T5 measured a washed card ' +
      'going out as a picture. An opaque pale status color curated by the theme (1.0 core, §8.2) settles it.',
  },
  'lib/plugins/chart-family/kinds/heatmap/heatmap.styles.css': {
    count: 2,
    why: '--heatmap-pole (twice): the dark-face pole lifted halfway to white. Only the etch and tone finishes read it ' +
      '(the default cells paint --seq-N); it goes with the owner\'s ruling on the finish layer.',
  },
  'lib/plugins/chart-family/kinds/map/map.styles.css': {
    count: 1,
    why: 'the choropleth region: a continuous ramp (--mix per region), and every finish, pigment included, repaints it. ' +
      'Reading --seq-N means classing the map into five steps; it goes with the finish ruling.',
  },
  'lib/plugins/chart-family/kinds/risk-matrix/risk-matrix.styles.css': {
    count: 2,
    why: 'the critical band, a step past the vivid fail fill. No core token holds it (T1 marks --risk-critical-* AUDIT); ' +
      'a theme-curated critical tier settles it.',
  },
  'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.styles.css': {
    count: 4,
    why: 'a group disc held a lightness step off the hub (two OKLCH relative colors: onyx spends slot 4 on the hub\'s own ' +
      'ink), and the hub icon ink dimmed from the heading ink (two). Dropping the first re-opens a measured collision; ' +
      'it needs a hub color the theme curates apart from its categories.',
  },
};

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
/** The balanced call starting at `i` (at its name), or null. */
function callAt(text, i) {
  const open = text.indexOf('(', i);
  let depth = 0;
  for (let j = open; j < text.length; j += 1) {
    if (text[j] === '(') depth += 1;
    else if (text[j] === ')' && --depth === 0) return text.slice(i, j + 1);
  }
  return null;
}
/** Split a call's arguments on its top-level commas. */
function args(call) {
  const inner = call.slice(call.indexOf('(') + 1, -1);
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of inner) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
/**
 * Every computed color in a stylesheet: a color-mix() that is not a see-through wash, and relative color syntax.
 * A wash is `color-mix(in <space>, <a color with no mix inside>, transparent)`, in any space.
 */
function formulas(css) {
  const text = stripComments(css);
  const out = [];
  for (const m of text.matchAll(/\b(color-mix|oklch|oklab|lch|lab|hsl|rgb|color)\(/g)) {
    const call = callAt(text, m.index);
    if (!call) continue;
    if (m[1] !== 'color-mix') {
      if (/^\w+\(from /.test(call)) out.push(call.slice(0, 90));
      continue;
    }
    const [, a, b] = args(call);
    const wash = b === 'transparent' && !/color-mix\(|\(from /.test(a || '');
    if (!wash) out.push(call.slice(0, 90));
  }
  return out;
}
/** Count declarations, not matches: one declaration may hold two arms of one formula. */
function formulaDeclarations(css) {
  return stripComments(css).split(/[;{}]/).filter((decl) => formulas(`${decl};`).length > 0);
}

test('the renderers compute no color outside see-through washes and the ledger', () => {
  const bad = [];
  for (const file of FILES) {
    const rel = path.relative(ROOT, file);
    const n = formulaDeclarations(fs.readFileSync(file, 'utf8')).length;
    const allowed = LEDGER[rel]?.count ?? 0;
    if (n > allowed) bad.push(`${rel}: ${n} computed-color declaration(s), the ledger allows ${allowed}`);
  }
  assert.deepEqual(bad, [], 'read a theme token (or a fixed fallback color) instead, or argue a ledger line');
});

test('every ledger line still describes a formula that exists (the ledger only shrinks)', () => {
  const stale = [];
  for (const [rel, { count }] of Object.entries(LEDGER)) {
    const n = formulaDeclarations(fs.readFileSync(path.join(ROOT, rel), 'utf8')).length;
    if (n < count) stale.push(`${rel}: the ledger allows ${count}, the file holds ${n}; lower the count`);
  }
  assert.deepEqual(stale, []);
});

test('the detector catches a mix, a relative color and a nested wash, and lets a plain wash through', () => {
  assert.equal(formulaDeclarations('a { fill: color-mix(in oklab, var(--x) 24%, var(--bg)); }').length, 1);
  assert.equal(formulaDeclarations('a { fill: oklch(from var(--x) calc(l * 0.5) c h); }').length, 1);
  assert.equal(formulaDeclarations('a { fill: color-mix(in srgb, color-mix(in oklab, var(--x) 50%, white) 10%, transparent); }').length, 1);
  assert.equal(formulaDeclarations('a { fill: color-mix(in srgb, var(--x) 10%, transparent); }').length, 0);
  assert.equal(formulaDeclarations('a { fill: var(--cat-1-pale, light-dark(#C4D6EF, #051B3B)); }').length, 0);
});
