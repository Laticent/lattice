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
 * This holds every stylesheet under lib/ to that. Mermaid is the exception by design: it keeps its own
 * design language and paints from the fill tier `--cat-N-pale` and the mark tier `--cat-N-edge`, never
 * `--cat-N`, which is reserved for our charts; the Mermaid arms below hold that. A border, rule or stroke
 * keeps `-edge`.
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

// Mermaid keeps its own design language, apart from our charts: it paints from the fill tier `--cat-N-pale`
// and the mark tier `--cat-N-edge`, never the chart solid `--cat-N` (owner, 2026-12-07: "cat-n are reserved
// for our charts").
const MERMAID_FILES = ['lib/plugins/mermaid/mermaid.styles.css', 'lib/plugins/mermaid/shared/mermaid-theme-map.js'];
/** Every bare chart-solid read (`var(--cat-N)` or a map entry 'cat-N') in a text, comments stripped. */
function chartSolidReads(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  return [...code.matchAll(/var\(--cat-\d+\)|['"]cat-\d+['"]/g)].map((m) => m[0]);
}

test('Mermaid never reads the chart solid --cat-N: that tier is our charts\' alone', () => {
  for (const f of MERMAID_FILES) assert.deepEqual(chartSolidReads(fs.readFileSync(path.join(ROOT, f), 'utf8')), [], f);
});

test('the Mermaid xychart bars fill from the fill tier, with its ink, outlined and lined in the mark tier', () => {
  const { MERMAID_VAR_MAP } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js');
  const xy = MERMAID_VAR_MAP.xyChart.nested;
  assert.deepEqual(xy.plotColorPalette.joinVars, [1, 2, 3, 4, 5, 6].map((n) => `cat-${n}-pale`));
  assert.equal(xy.dataLabelColor.var, 'on-cat-pale');
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
  for (let i = 0; i < 6; i++) {
    assert.match(css, new RegExp(`\\.bar-plot-${i} rect \\{ stroke: var\\(--cat-${i + 1}-edge\\)`), `bar series ${i + 1} outlined in its mark`);
    assert.match(css, new RegExp(`\\.line-plot-${i} path \\{ stroke: var\\(--cat-${i + 1}-edge\\)`), `line series ${i + 1} drawn in its mark`);
  }
});

test('the Mermaid radar areas and swatches fill from the fill tier and outline in the mark tier', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
  for (const shape of ['radarCurve', 'radarLegendBox']) {
    const rules = [...css.matchAll(new RegExp(`\\.${shape}-(\\d+) \\{ fill: var\\(--cat-(\\d+)(-[a-z]+)?\\) !important; stroke: var\\(--cat-(\\d+)(-[a-z]+)?\\)`, 'g'))];
    assert.equal(rules.length, 8, `${shape}: eight series`);
    for (const [, i, n, fillTier, m, strokeTier] of rules) {
      assert.equal(Number(n), Number(i) + 1, `${shape}-${i} is series ${Number(i) + 1}`);
      assert.equal(m, n, `${shape}-${i}: one hue`);
      assert.equal(fillTier, '-pale', `${shape}-${i} fills from the fill tier`);
      assert.equal(strokeTier, '-edge', `${shape}-${i} outlines in the mark tier`);
    }
  }
  // The grid is not a category: a categorical fill on its nested rings compounded into a brown disc on dark.
  const grid = css.match(/\.radarGraticule \{([^}]*)\}/);
  assert.ok(grid, 'the radar graticule rule exists');
  assert.doesNotMatch(grid[1].replace(/\/\*[\s\S]*?\*\//g, ''), /fill:\s*var\(--cat-/, 'the graticule wears no categorical fill');
});

test('gitGraph branch lines and dots keep their hue on both canvases: the mark on light, the fill on dark', () => {
  // A branch line is wide and is the branch's identity. The mark tier alone is a pale tint on dark, and every
  // branch washed to cream, ice blue and lavender; on dark the fill tier is the jewel its own label pill wears.
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
  for (let i = 0; i < 8; i++) {
    const c = `light-dark\\(var\\(--cat-${i + 1}-edge\\), var\\(--cat-${i + 1}-pale\\)\\)`;
    assert.match(css, new RegExp(`\\.commit${i} \\{ fill: ${c} !important; stroke: ${c}`), `commit dot ${i}`);
    assert.match(css, new RegExp(`\\.arrow${i} \\{ stroke: ${c}`), `branch line ${i}`);
  }
});

test('the failing arm: a Mermaid read of the chart solid is caught', () => {
  assert.deepEqual(chartSolidReads(".radarCurve-0 { fill: var(--cat-1) !important; }\n/* var(--cat-2) */\n.b { fill: var(--cat-3-pale); }"), ['var(--cat-1)']);
  assert.deepEqual(chartSolidReads("plotColorPalette: { joinVars: ['cat-1', 'cat-2-pale'] },\n// 'cat-4' in a comment"), ["'cat-1'"]);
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
