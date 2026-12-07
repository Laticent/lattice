/**
 * A solid categorical FILL reads the vivid tier, never the bare mark.
 *
 * `--cat-N-edge` is the categorical STROKE tier: the deep mark on a light canvas and a pale tint
 * on a dark one, by contract (design/theming.md, the categorical slots). Painted as a fill (a band,
 * tag, pill, badge or bar) it reads vivid on light and washes to a near-white pastel on dark: the
 * owner saw a `decision` slide in cuoio dark whose four tag bands were cream, pale blue, lavender
 * and pale pink. `--cat-N-vivid` (lib/base/base.tokens.css) is the fill tier: the mark on light,
 * the strong solid `--cat-N` on dark, inked by `--on-cat-vivid`.
 *
 * This holds every stylesheet under lib/ to that, and holds the Mermaid xychart bars (a theme map,
 * not CSS) to it too. A border, rule, stroke or dot keeps `-edge`; this reads fills only.
 * engineering/decisions/2026-12-07-categorical-vivid-fill.md.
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
  // finish (the CSS Desk's lane), not a band. Logged in followups.d/ as an off-path dark-mode question.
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
      if (!NOT_A_SOLID_FILL.has(`${rel}|${h.prop}`)) bad.push(`${rel}:${h.line} ${h.prop} reads --cat-N-edge; a fill reads --cat-N-vivid`);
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

test('the Mermaid xychart bars and their value labels read the vivid tier', () => {
  const { MERMAID_VAR_MAP } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js');
  const xy = MERMAID_VAR_MAP.xyChart.nested;
  assert.deepEqual(xy.plotColorPalette.joinVars, [1, 2, 3, 4, 5, 6].map((n) => `cat-${n}-vivid`));
  assert.equal(xy.dataLabelColor.var, 'on-cat-vivid');
});

test('the Mermaid radar areas and their legend swatches read the vivid tier, and match', () => {
  // SVG `fill:` is out of the CSS scan above (a dot or an outlined node may rightly be a mark), so the
  // radar's two filled shapes are held by name: an area in one tier beside a swatch in the other read as
  // two colors for one series on a dark slide.
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
  for (const shape of ['radarCurve', 'radarLegendBox']) {
    const fills = [...css.matchAll(new RegExp(`\\.${shape}-(\\d+) \\{ fill: var\\(--cat-(\\d+)-([a-z]+)\\)`, 'g'))];
    assert.equal(fills.length, 8, `${shape}: eight series`);
    for (const [, i, n, tier] of fills) {
      assert.equal(tier, 'vivid', `${shape}-${i} fills from --cat-${n}-${tier}`);
      assert.equal(Number(n), Number(i) + 1, `${shape}-${i} is series ${Number(i) + 1}`);
    }
  }
  // One color per series: the outline too. A bare-mark stroke outlined both series in near-white on dark.
  const strokes = [...css.matchAll(/\.radarCurve-\d+ \{[^}]*stroke: var\(--cat-\d+-([a-z]+)\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(strokes)], ['vivid'], 'every radar curve strokes in the vivid tier');
  // The grid is not a category: a categorical fill on its nested rings compounded into a brown disc on dark.
  const grid = css.match(/\.radarGraticule \{([^}]*)\}/);
  assert.ok(grid, 'the radar graticule rule exists');
  assert.doesNotMatch(grid[1].replace(/\/\*[\s\S]*?\*\//g, ''), /fill:\s*var\(--cat-/, 'the graticule wears no categorical fill');
});

test('print bakes the printed mark: every vivid token has a --print- twin the offline bake can swap in', () => {
  // lattice.js overlayPrintVars swaps a token X for --print-X when one exists. Without the twin a baked
  // Mermaid SVG kept the SCREEN mark on a gray page (the checker's finding on this change).
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const missing = [...Array.from({ length: 12 }, (_, i) => `cat-${i + 1}-vivid`), 'on-cat-vivid']
    .filter((t) => !new RegExp(`--print-${t}\\s*:\\s*var\\(--print-`).test(css));
  assert.deepEqual(missing, []);
});

test('the failing arm: a band filled from the bare mark is caught, a border in it is not', () => {
  const css = '/* background: var(--cat-9-edge) in a comment */\n'
    + '.a { background: var(--cat-1-edge); }\n'
    + '.b { --card-tag-fill: var(--cat-2-edge); --card-tag-ink: var(--on-cat-edge); }\n'
    + '.c { border-bottom: 3px solid var(--cat-3-edge); --lat-pill-edge: var(--cat-4-edge); }\n'
    + '.d { background: var(--cat-5-vivid); }\n';
  assert.deepEqual(fillsFromMark(css), [{ prop: 'background', line: 2 }, { prop: '--card-tag-fill', line: 3 }]);
});
