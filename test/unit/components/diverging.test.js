/**
 * Unit: the DIVERGING classing (lib/plugins/chart-family/shared/diverging.js) and the three charts that paint the
 * theme's diverging ramp (`--div-1..9`, THEME 1.0 §4.1) through it: the heatmap's and the map's `diverging` variants,
 * and the bar's `diverging` signs (test/unit/components/bar.test.js holds the bar's sign mapping).
 *
 * The contract: symmetric equal intervals on one reach around the center; step 5 holds every value within ±reach/9
 * of the center; a value and its mirror sit on mirrored steps; the steps never run backward; a flat series is all
 * step 5; all-positive data never reaches the negative half. A chart stamps the step as `data-div` and paints nothing
 * itself.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const MarkdownIt = require('markdown-it');
const { tagsOf } = require('../../helpers/svg-tags');
const { DIV_STEPS, DIV_MID, DIV_SIGN_STEP, divReach, divStep, signStep } = require('../../../lib/plugins/chart-family/shared/diverging');
const heatmap = require('../../../lib/plugins/chart-family/kinds/heatmap/heatmap.transform');
const map = require('../../../lib/plugins/chart-family/kinds/map/map.transform');

/**
 * Every way a classing can break the contract, as a list of findings (empty when it holds). `cls(num, center, reach)`.
 * Checked over a grid of values on several centers and reaches, including the exact class edges.
 */
function classingFailures(cls) {
  const bad = [];
  for (const [center, reach] of [[0, 9], [0, 1], [100, 27], [-5, 0.45]]) {
    const at = (v) => cls(v, center, reach);
    // Center at 5, and the middle class is ±reach/9, closed.
    if (at(center) !== 5) bad.push(`center ${center} → ${at(center)}`);
    for (const f of [0.5, 1]) {
      for (const s of [1, -1]) if (at(center + s * f * reach / 9) !== 5) bad.push(`${s * f}/9 of reach → ${at(center + s * f * reach / 9)}`);
    }
    // The ends: ±reach lands on 1 and 9.
    if (at(center + reach) !== 9) bad.push(`+reach → ${at(center + reach)}`);
    if (at(center - reach) !== 1) bad.push(`−reach → ${at(center - reach)}`);
    // Equal intervals: class 5 ± k covers ((2k − 1)/9, (2k + 1)/9] of the reach.
    for (let k = 1; k <= 4; k += 1) {
      for (const f of [0.001, 0.5, 1]) {
        const d = ((2 * k - 1 + 2 * f) / 9) * reach;
        if (at(center + d) !== 5 + k) bad.push(`+${(d / reach).toFixed(3)} reach → ${at(center + d)}, want ${5 + k}`);
        if (at(center - d) !== 5 - k) bad.push(`−${(d / reach).toFixed(3)} reach → ${at(center - d)}, want ${5 - k}`);
      }
    }
    // Monotone and symmetric over a fine sweep.
    let prev = 0;
    for (let i = -300; i <= 300; i += 1) {
      const v = center + (i / 300) * reach;
      const n = at(v);
      if (n < 1 || n > 9) bad.push(`${v} → ${n} leaves 1..9`);
      if (n < prev) bad.push(`runs backward at ${v}`);
      prev = n;
      const m = at(2 * center - v);
      if (n + m !== 10) bad.push(`${v} → ${n} and its mirror → ${m} are not mirrored steps`);
    }
  }
  return [...new Set(bad)];
}

describe('the diverging classing (shared/diverging.js)', () => {
  test('nine steps, the middle is 5, the bar signs are 2 and 8', () => {
    assert.equal(DIV_STEPS, 9);
    assert.equal(DIV_MID, 5);
    assert.deepEqual({ ...DIV_SIGN_STEP }, { negative: 2, positive: 8 });
  });

  test('symmetric, equal-interval, monotone, centered on step 5', () => {
    assert.deepEqual(classingFailures(divStep), []);
  });

  test('failing arm: a plain floor over the span, a reversed scale and a middle with no width are caught', () => {
    // The obvious one-liner: nine classes of the span by floor. It puts +reach/9 in step 6 and −reach/9 in step 5.
    const floored = (v, c, r) => Math.max(1, Math.min(9, 1 + Math.floor(((v - (c - r)) / (2 * r)) * 9)));
    assert.ok(classingFailures(floored).length > 0, 'floor over the span is not symmetric');
    assert.ok(classingFailures((v, c, r) => 10 - divStep(v, c, r)).length > 0, 'a reversed scale');
    assert.ok(classingFailures((v, c, r) => (v === c ? 5 : divStep(v, c, r) === 5 ? (v < c ? 4 : 6) : divStep(v, c, r))).length > 0,
      'a middle that holds only the exact center');
  });

  test('the reach is the larger distance to either extreme; a flat or empty series has none', () => {
    assert.equal(divReach([-2, 5, 1]), 5);
    assert.equal(divReach([-7, 5, 1]), 7);
    assert.equal(divReach([110, 95], 100), 10);
    assert.equal(divReach([3, 3, 3], 3), 0);
    assert.equal(divReach([]), 0);
    assert.equal(divReach([Number.NaN, 2, Infinity]), 2, 'non-finite values are skipped');
  });

  test('a flat series is all step 5; a non-finite value is step 5', () => {
    for (const v of [3, 3, 3]) assert.equal(divStep(v, 3, divReach([3, 3, 3], 3)), 5);
    assert.equal(divStep(0, 0, 0), 5);
    assert.equal(divStep(Number.NaN, 0, 4), 5);
    assert.equal(divStep(2, 0, Infinity), 5);
  });

  test('all-positive data never reaches the negative half, all-negative never the positive', () => {
    const pos = [0.2, 1, 3, 8, 9];
    const r = divReach(pos);
    const steps = pos.map((v) => divStep(v, 0, r));
    assert.ok(steps.every((n) => n >= 5), steps.join(','));
    assert.equal(Math.max(...steps), 9, 'the largest value reaches the end');
    const neg = pos.map((v) => -v);
    assert.ok(neg.map((v) => divStep(v, 0, r)).every((n) => n <= 5));
  });

  test('the bar sign: below zero --div-2, at or above it --div-8', () => {
    assert.equal(signStep(-0.01), 2);
    assert.equal(signStep(-1e9), 2);
    assert.equal(signStep(0), 8);
    assert.equal(signStep(4), 8);
  });
});

const md = new MarkdownIt({ html: true });
const table = (body) => md.render(body);
const SIGNED = '|  | Q1 | Q2 | Q3 |\n| --- | --: | --: | --: |\n| A | +9 | -9 | 0 |\n| B | +0.5 | -3 | +5 |\n| C |  | +2.1 | -1 |\n';

describe('heatmap diverging', () => {
  const render = (tokens, body = SIGNED) => heatmap.transformSection(table(body), { cls: tokens.join(' '), classTokens: tokens });
  const cells = (html) => tagsOf(html, 'rect').filter((t) => t.attrs.class === 'heatmap-cell');

  test('every measured cell carries its diverging step as data-div, and no data-ramp', () => {
    const html = render(['heatmap', 'diverging']);
    const cs = cells(html);
    assert.equal(cs.length, 8, 'eight measured cells');
    assert.ok(cs.every((t) => !('data-ramp' in t.attrs)), 'no sequential stamp on a diverging cell');
    // reach 9: +9 → 9, −9 → 1, 0 → 5, +0.5 → 5 (within 1/9), −3 → 4 (exactly on the 3/9 edge: the step nearer the
    // center), +5 → 7 (on the 5/9 edge), +2.1 → 6, −1 → 5 (exactly 1/9: the middle is closed).
    assert.deepEqual(cs.map((t) => +t.attrs['data-div']), [9, 1, 5, 5, 4, 7, 6, 5]);
  });

  test('each value prints in the ink of its own step', () => {
    const html = render(['heatmap', 'diverging']);
    const vals = tagsOf(html, 'text').filter((t) => (t.attrs.class || '').includes('heatmap-value'));
    assert.ok(vals.length > 0);
    assert.ok(vals.every((t) => /^[1-9]$/.test(t.attrs['data-div'] || '')), 'each value names its step');
  });

  test('a positive value prints its plus sign on a diverging matrix, and only there', () => {
    const signed = render(['heatmap', 'diverging', 'scale']);
    assert.match(signed, />\+9</, 'the cell');
    assert.match(signed, />−1 to \+0\.5</, 'the key names the middle band with its signs, joined by a word');
    assert.doesNotMatch(render(['heatmap']), />\+\d/, 'a sequential matrix prints no plus');
  });

  test('the empty cell keeps the empty treatment', () => {
    const html = render(['heatmap', 'diverging']);
    const empty = tagsOf(html, 'rect').filter((t) => t.attrs.class === 'heatmap-cell heatmap-cell--empty');
    assert.equal(empty.length, 1);
    assert.ok(!('data-div' in empty[0].attrs) && !('data-ramp' in empty[0].attrs));
    assert.equal(empty[0].attrs['data-empty'], 'div', 'it wears the diverging ramp\'s own "no data" fill');
    const seq = tagsOf(render(['heatmap']), 'rect').filter((t) => t.attrs.class === 'heatmap-cell heatmap-cell--empty');
    assert.equal(seq[0].attrs['data-empty'], 'seq');
  });

  test('`scale` keys each diverging step a cell uses, positive end first, with the cells\' own class and step', () => {
    const html = render(['heatmap', 'diverging', 'scale']);
    const sw = tagsOf(html, 'rect').filter((t) => (t.attrs.class || '').startsWith('chart-key-swatch heatmap-cell'));
    assert.deepEqual(sw.map((t) => +t.attrs['data-div']), [9, 7, 6, 5, 4, 1]);
  });

  test('without `diverging` the heatmap keeps its five sequential stops', () => {
    const html = render(['heatmap']);
    assert.ok(cells(html).every((t) => [1, 3, 5, 7, 9].includes(+t.attrs['data-ramp']) && !('data-div' in t.attrs)));
  });

  test('a flat signed matrix is all step 5', () => {
    const html = render(['heatmap', 'diverging'], '|  | X | Y |\n| --- | --: | --: |\n| A | 0 | 0 |\n| B | 0 | 0 |\n');
    assert.deepEqual(cells(html).map((t) => +t.attrs['data-div']), [5, 5, 5, 5]);
  });
});

describe('map diverging', () => {
  const ul = (rows) => rows.map(([n, v]) => `<li>${n} <code>${v}</code></li>`).join('');
  const regions = (html) => tagsOf(html, 'path').filter((t) => (t.attrs.class || '').includes('map-region--div'));

  test('`diverging` picks the variant only for an all-number list', () => {
    const nums = map.parseMap(ul([['California', '+3'], ['Texas', '-2']]), map.BASEMAP);
    assert.equal(map.pickVariant(['map', 'us', 'diverging'], nums), 'diverging');
    assert.equal(map.pickVariant(['map', 'us'], nums), 'choropleth');
    const words = map.parseMap(ul([['California', 'West'], ['Texas', 'South']]), map.BASEMAP);
    assert.equal(map.pickVariant(['map', 'us', 'diverging'], words), 'highlight', 'a set stays a set');
  });

  test('each region paints its symmetric step around zero, and its key swatch the same step', () => {
    const m = map.parseMap(ul([['California', '+6'], ['Texas', '-6'], ['Ohio', '+0.4'], ['Florida', '-2.5']]), map.BASEMAP);
    const html = map.buildMap(m, 'diverging', ['map', 'us', 'diverging']);
    const byName = Object.fromEntries(regions(html).map((t) => [t.attrs['data-label'], +t.attrs['data-div']]));
    assert.deepEqual(byName, { California: 9, Texas: 1, Ohio: 5, Florida: 3 });
    assert.ok(regions(html).every((t) => !('data-ramp' in t.attrs)));
    const sw = tagsOf(html, 'rect').filter((t) => (t.attrs.class || '').includes('chart-key-swatch') && 'data-div' in t.attrs);
    assert.equal(sw.length, 4);
    for (const t of sw) assert.equal(t.attrs.fill, `var(--div-${t.attrs['data-div']})`, t.raw);
    assert.doesNotMatch(html, /--seq-|#[0-9a-f]{6}/i, 'no sequential step and no color literal');
  });

  test('all-positive data stays on the middle and the positive half', () => {
    const m = map.parseMap(ul([['California', '9'], ['Texas', '4'], ['Ohio', '0.5']]), map.BASEMAP);
    const html = map.buildMap(m, 'diverging', ['map', 'us', 'diverging']);
    assert.deepEqual(regions(html).map((t) => +t.attrs['data-div']).sort(), [5, 7, 9]);
  });
});

describe('no data, never by color alone (spec/PALETTE-1.0.md §4.1)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const KINDS = path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'chart-family', 'kinds');
  const css = (k) => fs.readFileSync(path.join(KINDS, k, `${k}.styles.css`), 'utf8');
  const ul = (rows) => rows.map(([n, v]) => `<li>${n} <code>${v}</code></li>`).join('');
  const empties = (html) => tagsOf(html, 'path').filter((t) => (t.attrs.class || '').split(' ').includes('map-region--empty'));
  /** The empty fill and the non-color mark a stylesheet gives an empty cell or region: [fill, dashed edge] per ramp. */
  function emptyPaint(sheet, sel) {
    const rule = (extra) => (sheet.match(new RegExp(`${sel}${extra}\\s*\\{([^}]*)\\}`)) || [])[1] || '';
    return { base: rule(''), div: rule('\\[data-empty="div"\\]') };
  }

  test('a magnitude map stamps every region with no row as empty, with its ramp; a highlight map does not', () => {
    const m = map.parseMap(ul([['California', '+6'], ['Texas', '-6']]), map.BASEMAP);
    const div = map.buildMap(m, 'diverging', ['map', 'us', 'diverging']);
    const named = tagsOf(div, 'path').filter((t) => 'data-mark' in t.attrs).length;
    const all = tagsOf(div, 'path').filter((t) => (t.attrs.class || '').startsWith('map-region')).length;
    assert.equal(empties(div).length, all - named, 'every unnamed region');
    assert.ok(empties(div).every((t) => t.attrs['data-empty'] === 'div' && !('data-mark' in t.attrs)));
    const seq = map.buildMap(map.parseMap(ul([['California', '6'], ['Texas', '2']]), map.BASEMAP), 'choropleth', ['map', 'us']);
    assert.ok(empties(seq).length > 0 && empties(seq).every((t) => t.attrs['data-empty'] === 'seq'));
    const hl = map.buildMap(map.parseMap(ul([['California', 'West'], ['Texas', 'South']]), map.BASEMAP), 'highlight', ['map', 'us']);
    assert.equal(empties(hl).length, 0, 'a set\'s unnamed land is its ground, not a missing value');
  });

  test('the map and the heatmap paint each ramp\'s own empty fill under a dotted edge', () => {
    for (const [kind, sel] of [['map', '\\.map-region--empty'], ['heatmap', '\\.heatmap-cell--empty']]) {
      const { base, div } = emptyPaint(css(kind), sel);
      assert.match(base, /stroke-dasharray:/, `${kind}: the empty mark is a dotted edge, not color alone`);
      assert.match(div, /fill:\s*var\(--div-empty\)/, `${kind}: a diverging empty paints --div-empty`);
    }
    assert.match(css('heatmap'), /\.heatmap-cell--empty\s*\{[^}]*fill:\s*var\(--seq-empty[,)]/);
    assert.match(css('map'), /--map-base:\s*var\(--seq-empty[,)]/);
    assert.doesNotMatch(css('map') + css('heatmap'), /var\(--div-5,/, 'the middle is never the empty fill');
  });

  test('failing arm: an empty rule with no dotted edge, or one painting the middle, is caught', () => {
    const { base, div } = emptyPaint('.x--empty { fill: var(--seq-empty); } .x--empty[data-empty="div"] { fill: var(--div-5); }', '\\.x--empty');
    assert.doesNotMatch(base, /stroke-dasharray:/);
    assert.doesNotMatch(div, /fill:\s*var\(--div-empty\)/);
  });
});

describe('the diverging marks on a chart (lib/plugins/chart-family/shared/diverging-marks.js, spec/PALETTE-1.0.md §4.1)', () => {
  const render = (tokens, body, ctx = {}) => heatmap.transformSection(table(body), { cls: tokens.join(' '), classTokens: tokens, ...ctx });
  const ul = (rows) => rows.map(([n, v]) => `<li>${n} <code>${v}</code></li>`).join('');
  const marks = (html) => tagsOf(html, 'path').filter((t) => t.attrs.class === 'div-marks');
  const values = (html) => tagsOf(html, 'text').filter((t) => (t.attrs.class || '').includes('heatmap-value'));
  /** Twelve columns of eight-character values: none fits its cell. */
  const DENSE = (() => {
    const cols = Array.from({ length: 12 }, (_, i) => `M${i + 1}`);
    const rows = ['A', 'B', 'C'].map((r, ri) => `| ${r} | ${cols.map((_, ci) => `${(ri - 1) * 40 + ci * 3 > 0 ? '+' : '-'}${Math.abs(((ri - 1) * 40 + ci * 3 + 0.25) * 37).toFixed(2)}`).join(' | ')} |`);
    return `|  | ${cols.join(' | ')} |\n| --- | ${cols.map(() => '--:').join(' | ')} |\n${rows.join('\n')}\n`;
  })();

  test('a heatmap that prints its numbers draws no marks: the number says the sign', () => {
    const html = render(['heatmap', 'diverging'], SIGNED);
    assert.ok(values(html).length > 0);
    assert.equal(marks(html).length, 0);
  });

  test('a heatmap whose numbers do not all fit prints none, and marks every cell off the middle', () => {
    const html = render(['heatmap', 'diverging'], DENSE);
    assert.equal(values(html).length, 0, 'all or none: no number prints when any would not fit');
    const cells = tagsOf(html, 'rect').filter((t) => t.attrs.class === 'heatmap-cell');
    const offMiddle = cells.filter((t) => t.attrs['data-div'] !== '5').length;
    const marked = marks(html).filter((t) => !t.raw.includes('chart-key')).length;
    assert.ok(offMiddle > 0);
    assert.ok(marks(html).every((t) => t.attrs['data-div-marks'] !== '5'), 'the middle carries no mark');
    assert.ok(marked >= offMiddle, 'every cell off the middle carries its marks');
  });

  test('every cell holds the same marks; the key shows them, at most four slots each way', () => {
    const html = render(['heatmap', 'diverging', 'scale'], DENSE);
    const count = (t) => (t.attrs.d.match(/M/g) || []).length / (t.attrs.d.includes('V') ? 2 : 1);
    const cellMarks = marks(html).filter((t) => 'data-mark-for' in t.attrs);
    const swatchMarks = marks(html).filter((t) => !('data-mark-for' in t.attrs));
    assert.equal(new Set(cellMarks.map(count)).size, 1, 'one count for every cell');
    assert.ok(swatchMarks.length > 0, 'the key draws marks');
    assert.ok(swatchMarks.every((t) => count(t) >= 2 && count(t) <= 8), `a swatch holds 2 to 8 marks (${swatchMarks.map(count)})`);
  });

  test('a cell\'s marks name the cell, so they dim with it on hover', () => {
    const html = render(['heatmap', 'diverging'], DENSE);
    const cellIds = new Set(tagsOf(html, 'rect').filter((t) => t.attrs.class === 'heatmap-cell').map((t) => t.attrs['data-mark']));
    const named = marks(html).filter((t) => 'data-mark-for' in t.attrs);
    assert.ok(named.length > 0 && named.every((t) => cellIds.has(t.attrs['data-mark-for'])));
  });

  test('a diverging map marks every region off the middle, never the middle, and its key swatches the same', () => {
    const m = map.parseMap(ul([['California', '+6'], ['Texas', '-6'], ['Ohio', '+0.4'], ['Florida', '-2.5']]), map.BASEMAP);
    const html = map.buildMap(m, 'diverging', ['map', 'us', 'diverging']);
    const steps = marks(html).map((t) => t.attrs['data-div-marks']);
    for (const s of ['9', '1', '3']) assert.ok(steps.filter((x) => x === s).length >= 2, `step ${s}: a region and its swatch`);
    assert.ok(!steps.includes('5'), 'Ohio, at the middle, has no marks');
    const regionIds = new Set(tagsOf(html, 'path').filter((t) => (t.attrs.class || '').includes('map-region--div')).map((t) => t.attrs['data-mark']));
    assert.ok(marks(html).filter((t) => 'data-mark-for' in t.attrs).every((t) => regionIds.has(t.attrs['data-mark-for'])), 'a region\'s marks name it');
  });

  test('the venue grows a map\'s marks to keep their size at the back row', () => {
    const m = map.parseMap(ul([['Texas', '-6']]), map.BASEMAP);
    const width = (ctx) => Math.max(...marks(map.buildMap(m, 'diverging', ['map', 'us', 'diverging'], undefined, undefined, ctx)).map((t) => +t.attrs['stroke-width']));
    assert.ok(width({ markGrowth: 8 / 3 }) > 2 * width({}), 'hall marks are drawn bigger than laptop marks');
  });

  test('a map key value the author typed with a hyphen prints a true minus', () => {
    const m = map.parseMap(ul([['Texas', '-6'], ['Ohio', '+2']]), map.BASEMAP);
    const html = map.buildMap(m, 'diverging', ['map', 'us', 'diverging']);
    assert.ok(html.includes('>\u22126<'), 'the key prints −6');
    assert.ok(!html.includes('>-6<'), 'no hyphen before the 6');
  });
});

describe('the diverging marks beyond the grid', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const bar = require('../../../lib/plugins/chart-family/kinds/bar/bar.transform');
  const { keySvg } = require('../../../lib/plugins/chart-family/shared/legend-svg-key');
  const marks = (html) => tagsOf(html, 'path').filter((t) => t.attrs.class === 'div-marks');

  test('a diverging bar chart\'s key marks its two sides, which a gray theme paints one gray', () => {
    // A tornado: two series of signed values, keyed by side.
    const nested = (g) => g.map(([l, k]) => `<li>${l}<ul>${k.map(([a, v]) => `<li>${a} <code>${v}</code></li>`).join('')}</ul></li>`).join('');
    const html = bar.buildBar(bar.parseBar(nested([['Price', [['Downside', '-4'], ['Upside', '+3']]], ['Volume', [['Downside', '-2'], ['Upside', '+5']]]])), { cls: 'bar diverging', classTokens: ['bar', 'diverging'] });
    const steps = new Set(marks(html).map((t) => t.attrs['data-div-marks']));
    assert.ok(steps.has('2') && steps.has('8'), `the key marks both sides (${[...steps]})`);
  });

  test('under a chart finish, a mark draws in the ink of the step the finish paints', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../../lib/plugins/chart-family/chart-family.styles.generated.css'), 'utf8');
    const fills = [...css.matchAll(/section\.chart-finish-(\w+) :where\(:is\(\.heatmap-cell[^)]*\)\[data-encodes="ramp"\]\[data-paint="fill"\]\[data-div="(\d)"\]\)[^{]*\{\s*fill: var\(--div-(\d)\)/g)]
      .map((m) => [m[1], m[2], m[3]]);
    assert.ok(fills.length > 0, 'the finishes remap diverging steps');
    for (const [finish, from, to] of fills) {
      const rule = new RegExp(`section\\.chart-finish-${finish} :where\\(\\.div-marks\\[data-div-marks="${from}"\\]\\)[^{]*\\{\\s*stroke: var\\(--div-${to}-mark\\)`);
      assert.match(css, rule, `${finish}: step ${from} painted as ${to} draws in --div-${to}-mark`);
    }
  });

  test('a key value that wraps still prints a true minus', () => {
    const out = keySvg({ rows: [{ label: 'Texas', value: '-$1,234,567,890.5M of revenue', swatchFill: 'var(--div-1)' }], diagramRight: 200, diagramHeight: 120, hasValues: true });
    const svg = (out && out.body) || '';
    assert.ok(svg.length > 0, 'the key draws');
    assert.ok(!/>-\$1/.test(svg) && svg.includes('\u2212'), 'the value starts with U+2212');
  });
});
