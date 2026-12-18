/**
 * Unit: a gantt's axis labels neither repeat nor run together.
 *
 * Mermaid spaces gantt ticks by the chart's span and prints every label: `axisFormat %b` on weekly ticks read
 * "Jan Jan Jan Jan Feb", and long labels (`%B %Y`, a long roadmap's dates) overlapped (audit deck and checker,
 * 2026-12-08). shared/baked-figure.js `finishGanttAxis` blanks a repeat and then a label that would overlap the last one
 * kept. A first fix set `tickInterval 1month` on month-only formats; it crowded a multi-year roadmap with 33 monthly
 * ticks, so it was replaced by this pass, which never adds a tick.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { finishGanttAxis } = require('../../../lib/plugins/mermaid/shared/baked-figure.js');

const tick = (x, label) => `<g class="tick" opacity="1" transform="translate(${x},0)"><line stroke="currentColor" y2="-111"/><text fill="#000" y="3" dy="1em" stroke="none" font-size="10" style="text-anchor: middle;">${label}</text></g>`;
const gantt = (ticks, role = 'gantt') => `<svg id="m" aria-roledescription="${role}" viewBox="0 0 1152 200"><style>#m{font-family:x;font-size:17.9px;fill:#000;}</style><g class="grid">${ticks.map(([x, l]) => tick(x, l)).join('')}</g></svg>`;
const labels = (svg) => [...svg.matchAll(/style="text-anchor: middle;">([^<]*)<\/text>/g)].map((m) => m[1]);

test('a label that repeats the one before it is blanked, and the tick stays', () => {
  const out = finishGanttAxis(gantt([[0, 'Jan'], [80, 'Jan'], [160, 'Jan'], [240, 'Feb'], [320, 'Feb'], [400, 'Mar']]));
  assert.deepEqual(labels(out), ['Jan', '', '', 'Feb', '', 'Mar']);
  assert.equal((out.match(/class="tick"/g) || []).length, 6);
});

test('a label that would overlap the last one kept is blanked: a multi-year roadmap reads by quarter, not as a smear', () => {
  // 33 monthly ticks across 1152 units at 17.9 px: "Jan 2026" is about 97 units wide, the spacing about 35.
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ticks = Array.from({ length: 33 }, (_, i) => [i * 35, `${months[i % 12]} ${2026 + Math.floor(i / 12)}`]);
  const shown = labels(finishGanttAxis(gantt(ticks))).map((l, i) => [i, l]).filter(([, l]) => l);
  assert.ok(shown.length >= 8 && shown.length <= 12, `${shown.length} labels shown`);
  for (let k = 1; k < shown.length; k++) assert.ok((shown[k][0] - shown[k - 1][0]) * 35 >= 97, 'kept labels do not overlap');
});

test('labels that fit are all kept, and other diagrams come back byte for byte', () => {
  const fit = gantt([[0, 'Jan 04'], [140, 'Jan 11'], [280, 'Jan 18']]);
  assert.equal(finishGanttAxis(fit), fit);
  const other = gantt([[0, 'Jan'], [80, 'Jan']], 'flowchart-v2');
  assert.equal(finishGanttAxis(other), other);
  const noFont = gantt([[0, 'Jan'], [80, 'Jan']]).replace('font-size:17.9px;', '');
  assert.equal(finishGanttAxis(noFont), noFont);
});

test('both hosts run it in their finishing passes', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8');
  assert.match(read('lib/plugins/mermaid/mermaid.bake.js'), /finishGanttAxis\(spacePieLegend\(finishSankeySvg\(svg\)\)\)/);
  assert.match(read('lib/plugins/mermaid/mermaid.hydrate.js'), /finishGanttAxis\(spacePieLegend\(finishSankeySvg\(result\.svg\)\)\)/);
});
