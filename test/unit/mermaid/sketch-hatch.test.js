/**
 * Unit: the hand-drawn flowchart's hatch stays visible, and the label over it stays legible.
 *
 * In `drawing: sketch`, rough.js draws a node's fill as hachure lines, and mermaid.styles.css colors them.
 * A pale opaque tint (`--accent-soft`) cut into thin lines vanished: 1.00 to 1.14:1 against the page. The hatch
 * is now a see-through wash of the accent; this reads that rule as shipped, composites it over each palette's
 * page in both modes, and holds two things:
 *   - the hatch line clears HATCH_FLOOR against the page. 1.4:1 is this gate's own floor for a texture that
 *     only has to be seen, not read (the 30% accent mix the wash replaced measured 1.53 to 1.94:1); measured
 *     worst 1.48:1 (burgundy dark), 2026-12-04;
 *   - the heading ink a label is drawn in clears 4.5:1 where it crosses a hatch line (worst 5.19:1).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr');
const { contrastRatio } = require('../../../lib/core/color');
const { baseThemeNames } = require('../../helpers/palette');

const ROOT = path.join(__dirname, '..', '..', '..');
const HATCH_FLOOR = 1.4;
const AA = 4.5;

function rootVars(css) {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = {};
  for (const block of s.match(/:root\s*\{[^}]*\}/g) || []) {
    for (const d of block.match(/--[a-z0-9-]+\s*:\s*[^;}]+/gi) || []) {
      const m = d.match(/--([a-z0-9-]+)\s*:\s*(.+)$/i);
      if (m) vars[m[1]] = m[2].trim();
    }
  }
  return vars;
}

/** The hatch's stroke expression, read off the shipped stylesheet. */
function hatchStroke(css) {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const m = /g\.nodes > g\.rough-node > g:first-of-type > path:first-child\s*\{([^}]*)\}/.exec(body);
  assert.ok(m, 'mermaid.styles.css must still color the flowchart sketch hatch (`g.rough-node … path:first-child`)');
  const s = /stroke\s*:\s*([^;!]+?)\s*(?:!important)?\s*;/.exec(m[1]);
  assert.ok(s, 'the hatch rule must set a stroke');
  return s[1];
}

/** `rgba(r,g,b,a)` over an opaque hex (sRGB source-over); a hex passes through. */
function over(value, belowHex) {
  const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(String(value).replace(/\s+/g, ''));
  if (!m) return value;
  const a = Number(m[4]);
  const under = [1, 3, 5].map((i) => Number.parseInt(belowHex.slice(i, i + 2), 16));
  return `#${[1, 2, 3].map((i, k) => Math.round(Number(m[i]) * a + under[k] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
}

/** Every [palette/mode, hatch-vs-page, label-on-hatch] for a stroke expression. */
function measure(stroke) {
  const base = rootVars(fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8'));
  const rows = [];
  for (const theme of baseThemeNames()) {
    const vars = { ...base, ...rootVars(fs.readFileSync(path.join(ROOT, 'palettes', theme, `${theme}.css`), 'utf8')) };
    for (const dark of [false, true]) {
      const bg = resolveTokenExpr('var(--bg)', vars, dark);
      const hatch = over(resolveTokenExpr(stroke, vars, dark), bg);
      rows.push({
        where: `${theme}/${dark ? 'dark' : 'light'}`,
        hatch: contrastRatio(hatch, bg),
        label: contrastRatio(resolveTokenExpr('var(--text-heading)', vars, dark), hatch),
      });
    }
  }
  return rows;
}

const STROKE = hatchStroke(fs.readFileSync(path.join(ROOT, 'lib', 'plugins', 'mermaid', 'mermaid.styles.css'), 'utf8'));

test('the sketch hatch stands off the page in every palette, both modes', () => {
  const low = measure(STROKE).filter((r) => r.hatch < HATCH_FLOOR);
  assert.deepEqual(low.map((r) => `${r.where} ${r.hatch.toFixed(2)}:1`), [], `the hatch (${STROKE}) must clear ${HATCH_FLOOR}:1 on the page`);
});

test('a label crossing a hatch line keeps AA', () => {
  const low = measure(STROKE).filter((r) => r.label < AA);
  assert.deepEqual(low.map((r) => `${r.where} ${r.label.toFixed(2)}:1`), []);
});

test('the gate can fail: the pale tint it replaced does not clear the floor', () => {
  const low = measure('var(--accent-soft)').filter((r) => r.hatch < HATCH_FLOOR);
  assert.ok(low.length > 0, 'the old --accent-soft hatch must fail this gate, or the gate measures nothing');
});
