'use strict';
// The kpi-pill-status-row lint reads a table (lint-core.js KPI_PILL_ROWS) of the color each kpi row gives
// its first pill. The engine sets those colors in kpi.styles.css with per-modifier `li:nth-child` hooks.
// This test derives the same table from the CSS and fails when the two disagree, so a re-tuned modifier
// cannot leave the lint warning about the old colors.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { KPI_PILL_ROWS } = require('../../../lib/authoring/lint-core.js');

const CSS = path.join(__dirname, '..', '..', '..', 'lib', 'components', 'evidence', 'kpi', 'kpi.styles.css');
const MODIFIERS = ['attention', 'ops', 'compliance', 'trajectory', 'lead'];
const BASE_EXCLUDES = /^section\.kpi:where\(((?::not\(\.[a-z]+\))+)\) > \.cell-stage > ol > li$/;

/** Every rule that paints a kpi row's pill a status color: { modifier|'base', row|null, color, excluded }. */
function pillHooks(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const hooks = [];
  for (const [, sel, body] of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const color = /--lat-pill-bg:\s*var\(--state-(pass|warn)-hue\)/.exec(body)?.[1];
    if (!color) continue;
    for (const s of sel.split(',').map((x) => x.trim())) {
      const base = BASE_EXCLUDES.exec(s);
      if (base) {
        hooks.push({ modifier: 'base', row: null, color, excluded: [...base[1].matchAll(/\.([a-z]+)/g)].map((m) => m[1]) });
        continue;
      }
      const own = /^section\.kpi\.([a-z]+) > \.cell-stage > ol > li(?::nth-child\((\d+)\))?$/.exec(s);
      if (own) hooks.push({ modifier: own[1], row: own[2] ? Number(own[2]) : null, color });
    }
  }
  return hooks;
}

/** The table the CSS implies, in the shape of KPI_PILL_ROWS. */
function tableFromCss(css) {
  const hooks = pillHooks(css);
  const table = {};
  for (const mod of ['briefing', ...MODIFIERS]) {
    const rows = [null, null, null, null];
    for (const h of hooks) {
      const applies = h.modifier === 'base' ? !h.excluded.includes(mod) : h.modifier === mod;
      if (!applies) continue;
      if (h.row === null) rows.fill(h.color);
      else if (h.row <= 4) rows[h.row - 1] = h.color;
    }
    table[mod] = rows;
  }
  return table;
}

test('KPI_PILL_ROWS matches the row colors kpi.styles.css paints', () => {
  const css = fs.readFileSync(CSS, 'utf8');
  assert.ok(pillHooks(css).length >= 6, 'expected the kpi pill hooks in kpi.styles.css; did the selectors change shape?');
  const fromCss = tableFromCss(css);
  assert.deepEqual(Object.fromEntries(Object.entries(KPI_PILL_ROWS).map(([k, v]) => [k, [...v]])), fromCss);
});

test('the reader sees a changed hook (it can fail)', () => {
  const css = fs.readFileSync(CSS, 'utf8');
  const moved = css.replace(/(section\.kpi\.attention > \.cell-stage > ol > li:nth-child\()1(\))/, '$12$2');
  assert.notEqual(moved, css, 'the attention row-1 hook was not found to move');
  assert.notDeepEqual(tableFromCss(moved).attention, [...KPI_PILL_ROWS.attention]);
});
