/**
 * A solid categorical FILL reads the chart's categorical solid, never the bare mark.
 *
 * `--cat-N-edge` is the categorical STROKE tier: the deep mark on a light canvas and a pale tint
 * on a dark one, by contract (design/theming.md, the categorical slots). Painted as a fill (a band,
 * tag, pill, badge or bar) it reads vivid on light and washes to a near-white pastel on dark: the
 * owner saw a `decision` slide in cuoio dark whose four tag bands were cream, pale blue, lavender
 * and pale pink. A solid fill reads `--cat-N` with `--on-cat` ink, the pair every chart bar and slice
 * paints with, in both modes (the owner, 2026-12-07: "light mode should also use the same categorical
 * colors for charts and their ink").
 *
 * This holds every stylesheet under lib/ to that, and holds the Mermaid xychart bars and radar (a
 * theme map and SVG fills, not CSS backgrounds) to it too. A border, rule, stroke or dot keeps `-edge`.
 * engineering/decisions/2026-12-07-categorical-solid-fill.md.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');

// A fill property, or a custom property whose name says it is a fill, set straight from a bare mark.
const FILL_FROM_MARK = /(?:^|[;{\s])(background(?:-color)?|--[a-z0-9-]*(?:fill|bg))\s*:\s*var\(--cat-(?:\d+|N)-edge\)/g;

// Not a solid fill this change owns, each with its reason.
const NOT_A_SOLID_FILL = new Map([
  // The base default of the theme's duotone partner: it feeds the `spectrum-duo` finish gradient, a
  // finish (the CSS Desk's lane), not a band. Logged: followups.d/3937-p3-tag-bg-duo-dark.md.
  ['lib/base/base.tokens.css|--tag-bg', 'the spectrum-duo finish partner, not a solid fill'],
]);

function cssFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'vendor' && e.name !== 'node_modules') cssFiles(p, out); } else if (e.name.endsWith('.css') && !e.name.includes('.generated.')) out.push(p);
  }
  return out;
}

/** Every `prop: var(--cat-N-edge)` fill in a CSS text, comments stripped: [{prop, line}]. */
function fillsFromMark(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const hits = [];
  for (const m of text.matchAll(FILL_FROM_MARK)) hits.push({ prop: m[1], line: text.slice(0, m.index).split('\n').length });
  return hits;
}

test('no stylesheet paints a solid fill from the bare categorical mark', () => {
  const bad = [];
  for (const f of cssFiles(path.join(ROOT, 'lib'))) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    for (const h of fillsFromMark(fs.readFileSync(f, 'utf8'))) {
      if (!NOT_A_SOLID_FILL.has(`${rel}|${h.prop}`)) bad.push(`${rel}:${h.line} ${h.prop} reads --cat-N-edge; a fill reads --cat-N`);
    }
  }
  assert.deepEqual(bad, []);
});

test('every named exception still exists, so a fixed one deletes its line', () => {
  const seen = new Set();
  for (const f of cssFiles(path.join(ROOT, 'lib'))) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    for (const h of fillsFromMark(fs.readFileSync(f, 'utf8'))) seen.add(`${rel}|${h.prop}`);
  }
  assert.deepEqual([...NOT_A_SOLID_FILL.keys()].filter((k) => !seen.has(k)), []);
});

test('the Mermaid xychart bars and their value labels read the chart pair', () => {
  const { MERMAID_VAR_MAP } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js');
  const xy = MERMAID_VAR_MAP.xyChart.nested;
  assert.deepEqual(xy.plotColorPalette.joinVars, [1, 2, 3, 4, 5, 6].map((n) => `cat-${n}`));
  assert.equal(xy.dataLabelColor.var, 'on-cat');
});

test('the Mermaid radar areas, outlines and legend swatches read the chart solid, and match', () => {
  // SVG `fill:` is out of the CSS scan above (a dot or an outlined node may rightly be a mark), so the
  // radar's two filled shapes are held by name: an area in one tier beside a swatch in the other read as
  // two colors for one series on a dark slide.
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
  for (const shape of ['radarCurve', 'radarLegendBox']) {
    const fills = [...css.matchAll(new RegExp(`\\.${shape}-(\\d+) \\{ fill: var\\(--cat-(\\d+)(-[a-z]+)?\\)`, 'g'))];
    assert.equal(fills.length, 8, `${shape}: eight series`);
    for (const [, i, n, tier] of fills) {
      assert.equal(tier, undefined, `${shape}-${i} fills from --cat-${n}${tier}, not the chart solid --cat-${n}`);
      assert.equal(Number(n), Number(i) + 1, `${shape}-${i} is series ${Number(i) + 1}`);
    }
  }
  // One color per series: the outline too. A bare-mark stroke outlined both series in near-white on dark.
  const strokes = [...css.matchAll(/\.radarCurve-\d+ \{[^}]*stroke: var\(--cat-\d+(-[a-z]+)?\)/g)].map((m) => m[1] ?? 'solid');
  assert.equal(strokes.length, 8, 'eight radar curve strokes');
  assert.deepEqual([...new Set(strokes)], ['solid'], 'every radar curve strokes in the chart solid');
  // The grid is not a category: a categorical fill on its nested rings compounded into a brown disc on dark.
  const grid = css.match(/\.radarGraticule \{([^}]*)\}/);
  assert.ok(grid, 'the radar graticule rule exists');
  assert.doesNotMatch(grid[1].replace(/\/\*[\s\S]*?\*\//g, ''), /fill:\s*var\(--cat-/, 'the graticule wears no categorical fill');
});

test('print bakes the printed chart grays: every --cat-N has a --print- twin the offline bake can swap in', () => {
  // lattice.js overlayPrintVars swaps a token X for --print-X when one exists. `section.print` remaps --cat-N
  // to --print-chart-N in CSS only; without the twin a baked Mermaid SVG kept the SCREEN color on paper.
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const missing = Array.from({ length: 12 }, (_, i) => `cat-${i + 1}`)
    .filter((t) => !new RegExp(`--print-${t}\\s*:\\s*var\\(--print-chart-`).test(css));
  assert.deepEqual(missing, []);
  assert.match(css, /--print-on-cat\s*:/, 'the printed ink exists');
});

test('the failing arm: a band filled from the bare mark is caught, a border in it is not', () => {
  const css = '/* background: var(--cat-9-edge) in a comment */\n'
    + '.a { background: var(--cat-1-edge); }\n'
    + '.b { --card-tag-fill: var(--cat-2-edge); --card-tag-ink: var(--on-cat-edge); }\n'
    + '.c { border-bottom: 3px solid var(--cat-3-edge); --lat-pill-edge: var(--cat-4-edge); }\n'
    + '.d { background: var(--cat-5); }\n';
  assert.deepEqual(fillsFromMark(css), [{ prop: 'background', line: 2 }, { prop: '--card-tag-fill', line: 3 }]);
});

// The scan above sees a fill only where it is WRITTEN from the mark. `decision` and `roadmap` fill
// through a component token (`--decision-accent-deep`, `--phase-fill`), so the owner's own slide
// passed it on main. These read the cycle that feeds each fill.

/** Each slot's value for a token across nth-child cycle rules: {N: 'var(--cat-N…)'}. */
function cycleValues(css, token) {
  const out = {};
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of text.matchAll(/nth-child\((8n(?:\+(\d))?)\)[^{]*\{([^}]*)\}/g)) {
    const slot = m[2] ? Number(m[2]) : 8;
    const v = m[3].match(new RegExp(`${token}\\s*:\\s*([^;]+)`));
    if (v) out[slot] = v[1].trim();
  }
  return out;
}

const CHART_SOLIDS = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, `var(--cat-${n})`]));

test('decision tags fill from the chart solid through their cycle (the owner\'s slide)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/components/comparison/decision/decision.styles.css'), 'utf8');
  assert.deepEqual(cycleValues(css, '--decision-accent-deep'), CHART_SOLIDS);
  assert.match(css, /--card-tag-fill:\s*var\(--decision-accent-deep/, 'the tag fills from the cycle');
  assert.match(css, /--card-tag-ink:\s*var\(--on-cat\)/, 'with the chart ink');
});

test('roadmap pills fill from the chart solid, in the table and on horizon cards', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/roadmap/roadmap.styles.css'), 'utf8');
  // The lane cycle (tbody rows); the header cycle runs one column over, past the label column.
  const lanes = css.split('\n').filter((l) => l.includes('tbody tr:nth-child')).join('\n');
  assert.deepEqual(cycleValues(lanes, '--phase-fill'), CHART_SOLIDS);
  const js = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/roadmap/roadmap.transform.js'), 'utf8');
  assert.match(js, /const solid = `var\(--cat-\$\{/, 'a horizon card\'s pill reads --cat-N');
  assert.match(js, /--phase-fill:\$\{solid\}/, 'and the card carries it');
});

test('a finish that re-points --phase-accent re-points the pill fill with it', () => {
  // chart-finish-tone draws a roadmap in one hue by setting --phase-accent; a pill reading --phase-fill
  // kept its categorical color under it (blue, orange, green beside one-hue lanes). The finish now sets
  // its own slot, --finish-phase-fill, and the pill's placing rule reads it first: precedence by
  // structure, no !important over the horizon card's inline --phase-fill (HARD RULE #36).
  const gen = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/chart-family.styles.generated.css'), 'utf8');
  const finishesWithAccent = new Set([...gen.matchAll(/chart-finish-([a-z-]+)[^{]*\{[^{}]*--phase-accent\s*:/g)].map((m) => m[1]));
  const finishesWithFill = new Set([...gen.matchAll(/chart-finish-([a-z-]+)[^{]*\{[^{}]*--finish-phase-fill\s*:/g)].map((m) => m[1]));
  assert.ok(finishesWithAccent.size > 0, 'a finish sets --phase-accent');
  assert.deepEqual([...finishesWithAccent].filter((f) => !finishesWithFill.has(f)), [], 'every finish that re-points --phase-accent sets --finish-phase-fill');
  assert.doesNotMatch(gen, /--finish-phase-fill:[^;]*!important/, 'the slot needs no force');
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/roadmap/roadmap.styles.css'), 'utf8');
  const placing = [...css.matchAll(/--lat-pill-bg:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => v.includes('--phase-fill'));
  assert.ok(placing.length >= 2, 'the header and horizon pills place their fill');
  for (const v of placing) assert.match(v, /^var\(--finish-phase-fill, var\(--phase-fill,/, 'the finish slot is read first');
});

test('the failing arm: a cycle on the bare mark is caught', () => {
  const pre = 'li:nth-child(8n+1) { --decision-accent-deep:var(--cat-1-edge); }\nli:nth-child(8n) { --decision-accent-deep:var(--cat-8-edge); }';
  assert.notDeepEqual(cycleValues(pre, '--decision-accent-deep'), CHART_SOLIDS);
  assert.deepEqual(cycleValues(pre, '--decision-accent-deep'), { 1: 'var(--cat-1-edge)', 8: 'var(--cat-8-edge)' });
});
