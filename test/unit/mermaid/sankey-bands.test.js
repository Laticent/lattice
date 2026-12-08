// The sankey pass (lib/plugins/mermaid/shared/baked-figure.js `finishSankeySvg`) and the band rules
// (mermaid.styles.css § SANKEY). On a dark deck Mermaid's bands multiplied to near-black on the canvas;
// the pass paints the labels after the bands, drops the inline multiply, and classes each bar with its
// category and each band with its source bar's, so the sheet paints saturated bars and quiet one-color bands.
// The fixture is Mermaid 11's own sankey output for a six-bar budget (test/fixtures/mermaid-sankey-raw.svg).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { finishSankeySvg } = require('../../../lib/plugins/mermaid/shared/baked-figure.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'test/fixtures/mermaid-sankey-raw.svg'), 'utf8').trim();
const SHEET = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
const cats = (svg, cls) => [...svg.matchAll(new RegExp(`<g class="${cls}( lattice-cat-(\\d+))?"`, 'g'))].map((m) => m[2] || '-');

test('the fixture is Mermaid\'s raw shape: labels before bands, multiply inline, no category classes', () => {
  assert.ok(RAW.indexOf('<g class="node-labels"') < RAW.indexOf('<g class="links"'));
  assert.match(RAW, /<g class="link" style="mix-blend-mode: multiply;">/);
  assert.doesNotMatch(RAW, /lattice-cat-/);
});

test('the labels paint after the bands', () => {
  const out = finishSankeySvg(RAW);
  assert.ok(out.lastIndexOf('<g class="node-labels"') > out.lastIndexOf('<g class="links"'), 'labels must follow the bands');
  assert.ok(out.endsWith('</g></svg>'));
  // The labels moved, not copied: the same six names, once each.
  assert.equal((out.match(/<g class="node-labels"/g) || []).length, 1);
  assert.equal((out.match(/<text\b/g) || []).length, (RAW.match(/<text\b/g) || []).length);
});

test('no band keeps Mermaid\'s inline multiply', () => {
  assert.doesNotMatch(finishSankeySvg(RAW), /style="mix-blend-mode/);
});

test('each bar names its category by position, each band its source bar\'s', () => {
  const out = finishSankeySvg(RAW);
  assert.deepEqual(cats(out, 'node'), ['1', '2', '3', '4', '5', '6']);
  // Revenue (bar 1) feeds Engine, Studio and Docs; Engine (2) feeds Payroll and Cloud; Studio (3) the same.
  assert.deepEqual(cats(out, 'link'), ['1', '1', '1', '2', '2', '3', '3']);
});

test('a band finds its source by fill AND right edge, past ten bars where fills repeat', () => {
  // Eleven bars: the eleventh is Tableau's first color again, so a fill-only match would name bar 1.
  const bar = (i, x, fill) => `<g class="node" id="node-${i}" transform="translate(${x},0)" x="${x}" y="0"><rect height="10" width="10" fill="${fill}"/></g>`;
  const fills = ['#4e79a7', '#f28e2c', '#e15759', '#76b7b2', '#59a14f', '#edc949', '#af7aa1', '#ff9da7', '#9c755f', '#bab0ab', '#4e79a7'];
  const nodes = fills.map((f, i) => bar(i + 1, i === 10 ? 500 : i * 40, f)).join('');
  const link = (x1, c) => `<g class="link"><linearGradient id="g${x1}" gradientUnits="userSpaceOnUse" x1="${x1}" x2="900"><stop offset="0%" stop-color="${c}"/><stop offset="100%" stop-color="#000"/></linearGradient><path d="M0,0"/></g>`;
  const svg = `<svg><g class="nodes">${nodes}</g><g class="node-labels"><text>a</text></g><g class="links">${link(510, '#4e79a7')}${link(10, '#4e79a7')}${link(999, '#4e79a7')}</g></svg>`;
  const out = finishSankeySvg(svg);
  assert.deepEqual(cats(out, 'node'), ['1', '2', '3', '4', '5', '6', '7', '8', '1', '2', '3'], 'the cycle runs past ten bars');
  assert.deepEqual(cats(out, 'link'), ['3', '1', '-'], 'bar 11 (right edge 510) is cat 3; bar 1 (right edge 10) is cat 1; no bar ends at 999');
});

test('the pass is idempotent, and no other family is touched', () => {
  const once = finishSankeySvg(RAW);
  assert.equal(finishSankeySvg(once), once);
  const flow = '<svg><g class="node-labels"><text>a\nb</text></g><linearGradient x1="0" x2="1"><stop stop-color="#000"/></linearGradient></svg>';
  assert.equal(finishSankeySvg(flow), flow);
});

test('the sheet paints saturated bars and quiet bands from the theme\'s tokens, never a hex', () => {
  for (let n = 1; n <= 8; n++) {
    assert.ok(SHEET.includes(`:is(section, figure) .lattice-cat-${n} { --sankey-edge: var(--cat-${n}-edge); --sankey-pale: var(--cat-${n}-pale); }`), `cat ${n} names its pair`);
  }
  assert.doesNotMatch(SHEET, /\.lattice-cat-9/, 'the cycle is eight categories');
  // Bars: the saturated member per mode. Bands: the same pair, quiet (30% light, 45% dark).
  assert.ok(SHEET.includes('svg[aria-roledescription="sankey"] g.node > rect { fill: light-dark(var(--sankey-edge), var(--sankey-pale)); }'));
  assert.ok(SHEET.includes('svg[aria-roledescription="sankey"] g.link > path { stroke: light-dark(color-mix(in srgb, var(--sankey-edge) 30%, transparent), color-mix(in srgb, var(--sankey-pale) 45%, transparent)); }'));
  // Sankey is out of the pale position cycle, so its bar rule needs no `!important`.
  assert.match(SHEET, /:where\(svg:not\(\.mindmapDiagram, \[aria-roledescription="sankey"\]\)\) g\.nodes > g\.node:nth-of-type\(1\)/);
  assert.doesNotMatch(SHEET, /:where\(svg:not\(\.mindmapDiagram\)\) g\.nodes > g\.node:nth-of-type/);
  // `normal`, outranking Mermaid's `#id .link` rule through the id lend, with no `!important`.
  assert.match(SHEET, /:is\(svg, #lattice-no-id\)\[aria-roledescription="sankey"\] g\.links > g\.link \{ mix-blend-mode: normal; stroke-opacity: 1; \}/);
  assert.match(SHEET, /svg\[aria-roledescription="sankey"\] g\.node-labels \{ font-size: inherit; \}/);
  assert.match(SHEET, /svg\[aria-roledescription="sankey"\] g\.node-labels text \{ paint-order: stroke; stroke: var\(--bg\);/);
  assert.doesNotMatch(SHEET, /stroke: var\(--cat-1-pale\) !important;\s*stroke-opacity: 0\.4 !important;/, 'the old one-color band rule is gone');
});
