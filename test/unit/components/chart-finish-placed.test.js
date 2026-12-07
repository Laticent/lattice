/**
 * THE PLACED MARKS have one painter each (css-architecture §4.1, §9.1, "a one-setter test").
 *
 * A placed mark (`PLACED`, `PLACED_RAMP` in tools/build-chart-finish-css.js) is painted by ONE placing rule in its member
 * sheet, which reads the chart finish's slot values as a `var()` fallback chain. The finish sets those values and paints
 * nothing, so it needs no `!important`. Two things keep that true until §6's slot check lands:
 *
 * 1. The generated finish sheet sets only custom properties on a placed mark: every rule that names one (outside an
 *    exclusion) declares `--*` only, and every class-free paint rule (`[data-encodes][data-paint]` with no mark class)
 *    excludes every placed mark that carries its encoding, so it cannot reach one.
 * 2. Each placed mark has exactly one member rule that sets its paint (`fill`, or `background` on an HTML mark). (Stroke width is layered on purpose: the family rule
 *    in chart-family.styles.css gives every data mark its hairline, and a member may restate it.)
 *
 * Accessibility and print textures paint with `!important` and still win; they are the named exit debt of the line
 * (`IMPORTANT_BUDGET` in tools/check-ownership.js), so this test does not count them.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build, PLACED, PLACED_RAMP, PLACED_TEXT } = require('../../../tools/build-chart-finish-css');
const { loadAll } = require('../../../lib/components');

const ROOT = path.join(__dirname, '../../..');
const MEMBER = {
  wedge: 'lib/plugins/chart-family/kinds/piechart/piechart.styles.css',
  'bar-mark': 'lib/plugins/chart-family/kinds/bar/bar.styles.css',
  'bar-mark--div': 'lib/plugins/chart-family/kinds/bar/bar.styles.css',
  'journey-actor-dot': 'lib/plugins/chart-family/kinds/journey/journey.styles.css',
};
/** The property a placed mark is painted with: `fill` on an SVG mark, `background` on an HTML mark that carries text. */
const PAINT = { fill: 'fill', bg: 'background' };
const parse = (css) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:supports|media)[^{]*\{/g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    sel: m[1].trim(),
    decls: m[2].split(';').map((d) => d.trim()).filter(Boolean),
  }));
/** The selector with every `:not(...)` removed (nested parentheses included), so an exclusion never counts as a match. */
const withoutNots = (sel) => {
  let out = '';
  for (let i = 0; i < sel.length; i++) {
    if (sel.startsWith(':not(', i)) {
      let depth = 0;
      for (i += 4; i < sel.length; i++) {
        if (sel[i] === '(') depth++;
        else if (sel[i] === ')' && --depth === 0) break;
      }
      continue;
    }
    out += sel[i];
  }
  return out;
};
const names = (sel, cls) => new RegExp(`\\.${cls}(?![-\\w])`).test(withoutNots(sel));
const ALL_PLACED = [...PLACED, ...PLACED_RAMP, ...PLACED_TEXT];

test('the placed lists name the marks this test knows', () => {
  assert.deepEqual(ALL_PLACED.slice().sort(), Object.keys(MEMBER).sort());
});

test('the finish sheet sets only custom properties on a placed mark', () => {
  const rules = parse(build());
  for (const cls of ALL_PLACED) {
    const hits = rules.filter((r) => names(r.sel, cls));
    for (const r of hits) {
      const paint = r.decls.filter((d) => !d.startsWith('--'));
      assert.deepEqual(paint, [], `a finish rule paints .${cls}: ${r.sel.split('\n')[0].slice(0, 120)}`);
    }
  }
  assert.ok(rules.some((r) => names(r.sel, 'bar-mark--div')), 'the diverging bar has slot rules to check');
});

test('a class-free finish paint rule excludes every placed mark that carries its encoding', () => {
  // What each placed mark's kernel stamps on it (its manifest's `kernel.marks` rows): a class-free rule keyed to
  // `[data-encodes="X"][data-paint="P"]` reaches every mark that carries X and P, unless it excludes it.
  const stamps = new Map();
  for (const m of loadAll()) for (const r of m.kernel?.marks || []) if (ALL_PLACED.includes(r.class)) stamps.set(r.class, r);
  assert.deepEqual([...stamps.keys()].sort(), ALL_PLACED.slice().sort(), 'every placed mark has a manifest row');
  let checked = 0;
  for (const r of parse(build())) {
    const key = r.sel.match(/\[data-encodes="([a-z]+)"\]\[data-paint="([a-z]+)"\]/);
    if (!key || !PAINT[key[2]]) continue;
    if (!r.decls.some((d) => new RegExp(`^${PAINT[key[2]]}\\s*:`).test(d))) continue;
    const where = withoutNots(r.sel).replace(/(?:section|figure)(?::is\([^)]*\)|\.chart-finish-[a-z]+)+/g, '');
    if (/\.[a-z][\w-]*/.test(where)) continue; // keyed to mark classes: the test above covers a placed one
    for (const [cls, row] of stamps) {
      if (row.encodes !== key[1] || row.paint !== key[2]) continue;
      checked++;
      assert.match(r.sel, new RegExp(`:not\\([^)]*\\.${cls}(?![-\\w])`), `a class-free ${key[2]} rule can reach .${cls}: ${r.sel.split('\n')[0].slice(0, 120)}`);
    }
  }
  assert.ok(checked > 0, 'at least one class-free paint rule was checked');
});

test('each placed mark has exactly one member rule that sets its paint', () => {
  const paintOf = new Map();
  for (const m of loadAll()) for (const r of m.kernel?.marks || []) if (ALL_PLACED.includes(r.class)) paintOf.set(r.class, PAINT[r.paint]);
  for (const cls of ALL_PLACED) {
    const prop = paintOf.get(cls);
    const rules = parse(fs.readFileSync(path.join(ROOT, MEMBER[cls]), 'utf8'));
    // A rule that names the bar's base class reaches a diverging bar too, unless it is keyed to the category container.
    const reaches = (sel) =>
      sel.split(',').some((s) => names(s, cls) || (cls === 'bar-mark--div' && names(s, 'bar-mark') && !/\.bar-cat\b/.test(s)));
    const setters = rules.filter((r) => reaches(r.sel) && r.decls.some((d) => new RegExp(`^${prop}\\s*:`).test(d) && !/!important/.test(d)));
    assert.equal(setters.length, 1, `.${cls} has ${setters.length} ${prop} setters: ${setters.map((r) => r.sel.slice(0, 80)).join(' | ')}`);
  }
});
