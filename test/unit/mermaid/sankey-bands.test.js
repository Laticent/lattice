// The sankey pass (lib/plugins/mermaid/shared/baked-figure.js `finishSankeySvg`) and the band rules
// (mermaid.styles.css § SANKEY). On a dark deck Mermaid's bands multiplied to near-black on the canvas;
// the pass paints the labels after the bands, drops the inline multiply, and classes each band with its
// source bar's category, so the sheet paints the band in that bar's pale fill, as on every diagram.
// The fixture is a reduced copy of Mermaid 12's sankey output for a six-bar budget, its <style> trimmed to the
// multiply rule (test/fixtures/mermaid-sankey-raw.svg).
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
  assert.ok(out.lastIndexOf('<g class="node-labels"') > out.lastIndexOf('<g class="links'), 'labels must follow the bands');
  assert.ok(out.endsWith('</g></svg>'));
  // The labels moved, not copied: the same six names, once each.
  assert.equal((out.match(/<g class="node-labels"/g) || []).length, 1);
  assert.equal((out.match(/<text\b/g) || []).length, (RAW.match(/<text\b/g) || []).length);
});

test('no band keeps Mermaid\'s inline multiply', () => {
  assert.doesNotMatch(finishSankeySvg(RAW), /style="mix-blend-mode/);
});

test('each band names its source bar\'s category; bars keep the shared position cycle', () => {
  const out = finishSankeySvg(RAW);
  assert.doesNotMatch(out, /<g class="node lattice-cat/, 'bars are colored by the shared cycle, not a class');
  // Revenue (bar 1) feeds Engine, Studio and Docs; Engine (2) feeds Payroll and Cloud; Studio (3) the same.
  assert.deepEqual(cats(out, 'link'), ['1', '1', '1', '2', '2', '3', '3']);
});

// Bars and bands as Mermaid draws them: a bar at (x, y) of height h; a band whose path starts on its source's
// right edge. `gradient` names the link's paint (Mermaid's default) or null for `linkColor: source|target|#hex`.
const bar = (i, x, y, h) => `<g class="node" id="node-${i}" transform="translate(${x},${y})" x="${x}" y="${y}"><rect height="${h}" width="10" fill="#4e79a7"/></g>`;
const band = (x, y, gradient) => `<g class="link">${gradient ? `<linearGradient id="g${x}${y}" gradientUnits="userSpaceOnUse" x1="${x}" x2="900"><stop offset="0%" stop-color="#4e79a7"/></linearGradient>` : ''}<path d="M${x},${y}C1,2,3,4,900,${y}" stroke="${gradient ? 'url(#g)' : '#4e79a7'}" stroke-width="5"/></g>`;
const sankey = (bars, bands) => `<svg><g class="nodes">${bars.join('')}</g><g class="node-labels"><text>a</text></g><g class="links">${bands.join('')}</g></svg>`;

test('a band finds its source by geometry: right edge and height, not color', () => {
  // Two bars share a column (right edge 10): the band's start height picks the right one, and every bar
  // has the same fill, so color could not.
  const svg = sankey([bar(1, 0, 0, 100), bar(2, 0, 120, 50), bar(3, 300, 0, 170)], [band(10, 40, true), band(10, 140, true), band(310, 60, true)]);
  assert.deepEqual(cats(finishSankeySvg(svg), 'link'), ['1', '2', '3']);
});

test('a band with no gradient (linkColor source, target or a hex) is classed the same way', () => {
  const svg = sankey([bar(1, 0, 0, 100), bar(2, 0, 120, 50)], [band(10, 40, false), band(10, 140, false)]);
  assert.deepEqual(cats(finishSankeySvg(svg), 'link'), ['1', '2']);
});

test('a band from a bar past the tenth stays unclassed, for the sheet\'s themed fallback', () => {
  const bars = Array.from({ length: 11 }, (_, i) => bar(i + 1, i * 40, 0, 50));
  const svg = sankey(bars, [band(10, 20, true), band(370, 20, true), band(410, 20, true), band(999, 20, true)]);
  // Bar 1 is cat 1; bar 10 (right edge 370) is cat 2; bar 11 (edge 410) is past the cycle; nothing ends at 999.
  assert.deepEqual(cats(finishSankeySvg(svg), 'link'), ['1', '2', '-', '-']);
});

test('every band is trimmed by the gap: 2 units, or 15% of a thin band, so small flows keep their ratios', () => {
  const widths = (svg) => [...svg.matchAll(/<g class="link[^"]*"[\s\S]*?stroke-width="([^"]+)"/g)].map((m) => Number(m[1]));
  // The fixture's seven bands, as Mermaid drew them, then 2 units narrower so the canvas shows between neighbors.
  assert.deepEqual(widths(RAW), [173, 129.75, 43.25, 129.75, 43.25, 86.5, 43.25]);
  assert.deepEqual(widths(finishSankeySvg(RAW)), [171, 127.75, 41.25, 127.75, 41.25, 84.5, 41.25]);
  // Thin flows lose 15%, not 2 units: 3.504 and 1.46 (values 12 and 5) keep their 2.4 ratio, and Mermaid's 1-unit
  // minimum stays distinct from 1.46 instead of both collapsing to one width.
  const thin = (w) => band(10, 40, true).replace('stroke-width="5"', `stroke-width="${w}"`);
  const out = widths(finishSankeySvg(sankey([bar(1, 0, 0, 100)], [thin(3.504), thin(1.46), thin(1)])));
  assert.deepEqual(out, [2.978, 1.241, 0.85]);
  assert.ok(Math.abs(out[0] / out[1] - 3.504 / 1.46) < 0.01, 'the 12-to-5 ratio holds');
  // A band the pass cannot class (its source is past the tenth bar) gets the same gap as its neighbors.
  const past = sankey(Array.from({ length: 11 }, (_, i) => bar(i + 1, i * 40, 0, 50)), [band(410, 20, true)]);
  assert.deepEqual(widths(finishSankeySvg(past)), [4.25]);
});

test('the pass is idempotent, and no other family is touched', () => {
  const once = finishSankeySvg(RAW);
  assert.equal(finishSankeySvg(once), once);
  const flow = '<svg><g class="node-labels"><text>a\nb</text></g><linearGradient x1="0" x2="1"><stop stop-color="#000"/></linearGradient></svg>';
  assert.equal(finishSankeySvg(flow), flow);
});

test('the sheet paints each band in its source bar\'s pale fill, never a hex, with no sankey-only bar rule', () => {
  for (let n = 1; n <= 8; n++) {
    assert.ok(SHEET.includes(`:is(section, figure) g.link.lattice-cat-${n} > path { stroke: var(--cat-${n}-pale); }`), `cat ${n} has a band rule`);
  }
  assert.doesNotMatch(SHEET, /\.lattice-cat-9/, 'the cycle is eight categories');
  // An unclassed band takes a low-specificity (0,0,2) fallback, so no Mermaid Tableau hex reaches a slide and every
  // class rule still wins.
  assert.ok(SHEET.includes(':is(section, figure) :where(g.links > g.link) > path { stroke: var(--cat-1-pale); }'));
  assert.match(SHEET, /:where\(svg:not\(\.mindmapDiagram\)\) g\.nodes > g\.node:nth-of-type\(1\)/, 'sankey bars stay on the shared cycle');
  assert.doesNotMatch(SHEET, /aria-roledescription="sankey"\] g\.node > rect/);
  // `normal`, outranking Mermaid's `#id .link` rule through the id lend, with no `!important`.
  assert.match(SHEET, /:is\(svg, #lattice-no-id\)\[aria-roledescription="sankey"\] g\.links > g\.link \{ mix-blend-mode: normal; stroke-opacity: 0\.75; \}/);
  assert.match(SHEET, /svg\[aria-roledescription="sankey"\] g\.node-labels \{ font-size: inherit; \}/);
  assert.doesNotMatch(SHEET, /stroke: var\(--cat-1-pale\) !important;\s*stroke-opacity: 0\.4 !important;/, 'the old one-color band rule is gone');
});
