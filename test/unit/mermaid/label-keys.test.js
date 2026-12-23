/**
 * Unit: the Mermaid labels that ignore the root `fontSize` still take the slide's label sizes.
 *
 * gitGraph draws its commit and tag labels from the theme keys `commitLabelFontSize` / `tagLabelFontSize` (Mermaid's
 * default 10 px), and a gantt's date ticks carry d3's `font-size="10"` attribute on the axis group and on each tick's
 * text. On the 25-type audit deck both printed at 10 px beside 17.9 px labels (2026-12-08). The theme map sets the
 * gitGraph keys from the voice's `label` role; a CSS rule makes the gantt axis and its text inherit the diagram size.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildDiagramTheme } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js');

const CSS = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'mermaid', 'mermaid.styles.css'), 'utf8');
const voice = {
  face: { body: 'Body', mono: 'Mono' },
  type: { label: { px: 15 }, node: { px: 17.9 }, title: { px: 17.9 }, key: { px: 21.4 }, value: { px: 21.4 } },
};

test('gitGraph commit and tag labels take the voice label size, a step under the node labels', () => {
  const theme = buildDiagramTheme(() => '', voice);
  assert.equal(theme.commitLabelFontSize, '15px');
  assert.equal(theme.tagLabelFontSize, '15px');
  assert.equal(theme.fontSize, '17.9px');
});

test('without a voice the gitGraph keys are left to Mermaid, like every size key', () => {
  const theme = buildDiagramTheme(() => '');
  assert.equal(theme.commitLabelFontSize, undefined);
  assert.equal(theme.tagLabelFontSize, undefined);
});

// Led by the figure wrapper, as every gantt rule is (test/unit/mermaid/gantt-status.test.js): a leading `:is()` is
// split by the minifier and loses the id lend.
const GANTT_AXIS = /\[data-lattice-figure\] > :is\(svg, #lattice-no-id\)\[aria-roledescription="gantt"\] :is\(g\.grid, g\.grid text\) \{ font-size: inherit; \}/;

test('a gantt\'s axis group and tick text inherit the diagram size over d3\'s font-size attribute', () => {
  assert.match(CSS, GANTT_AXIS);
});

test('the failing arms: a rule on the tick text alone, or a relative size, is caught', () => {
  // `1em` on the text resolves against the axis group's 10 px attribute, so it printed 10 px (measured 2026-12-08).
  assert.doesNotMatch('[aria-roledescription="gantt"] .tick text { font-size: 1em; }', GANTT_AXIS);
  assert.doesNotMatch('[aria-roledescription="gantt"] :is(g.grid, g.grid text) { font-size: 1em; }', GANTT_AXIS);
});

const { engineInitConfig, LAPTOP_NODE_PX } = require('../../../lib/plugins/mermaid/shared/init-directive.js');
const { textPx } = require('../../../lib/palette/voice.js');
const at = (px) => engineInitConfig({ fontSize: `${px}px`, fontFamily: 'Body' });

test('the slide-unit reference is the 1280 slide\'s node label size, in both shared modules', () => {
  assert.equal(LAPTOP_NODE_PX, textPx('node'));
  assert.equal(require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js').LAPTOP_NODE_PX, textPx('node'));
});

test('gitGraph labels keep the 1280 slide\'s ratio to the node size on every shape (its spacing is fixed)', () => {
  // A square deck: node 41.4, label 34.6 laid out against commit spacing tuned for 17.9 ran over the branch lines.
  const square = { face: voice.face, type: { ...voice.type, node: { px: 41.4 }, label: { px: 34.6 } } };
  assert.equal(buildDiagramTheme(() => '', square).commitLabelFontSize, `${Math.round((34.6 * 17.9 / 41.4) * 10) / 10}px`);
  assert.equal(buildDiagramTheme(() => '', voice).commitLabelFontSize, '15px');
});

test('gantt, xychart and quadrant boxes grow with the label size, so every shape lays out as the 1280 slide does', () => {
  // A square deck's labels are 41.4 px in a box no wider than a 1280 slide's: a fixed 1152-unit gantt piled its
  // dates into one smear there (checker, 2026-12-08).
  const laptop = at(17.9);
  const square = at(41.4);
  assert.equal(laptop.gantt.useWidth, 1152);
  assert.equal(laptop.xyChart.width, 900);
  assert.equal(laptop.quadrantChart.chartWidth, 460);
  // Mermaid's own defaults at 1280, so a landscape deck is unchanged; a hall venue's 30.6 px labels clipped in them.
  assert.equal(laptop.journey.width, 150);
  assert.equal(laptop.kanban.sectionWidth, 200);
  assert.equal(laptop.architecture.iconSize, 80);
  assert.equal(laptop.journey.taskFontFamily, 'Body', 'journey keeps its font family');
  for (const [k, get] of [['gantt', (c) => c.gantt.useWidth], ['xychart', (c) => c.xyChart.width], ['quadrant', (c) => c.quadrantChart.chartWidth], ['packet', (c) => c.packet.rowHeight * 10], ['journey', (c) => c.journey.width], ['kanban', (c) => c.kanban.sectionWidth], ['architecture', (c) => c.architecture.iconSize]]) {
    const ratio = get(square) / get(laptop);
    assert.ok(Math.abs(ratio - 41.4 / 17.9) < 0.01, `${k}: box grew ${ratio.toFixed(3)}x for a 2.313x label`);
  }
});

test('with no host label size, the slide-unit boxes are Mermaid\'s own', () => {
  // An author who pins a Mermaid theme sends no size; scaling by the 14 px fallback shrank every box (journey 117 of 150).
  const bare = engineInitConfig({});
  assert.equal(bare.journey.width, 150);
  assert.equal(bare.gantt.useWidth, 1152);
  assert.equal(bare.xyChart.width, 900);
  assert.equal(bare.packet.rowHeight, 32);
});

test('sequence reads the top-level fontSize, so the label size goes there, and only when the host sent one', () => {
  // Mermaid's sequence renderer copies the top-level `fontSize` (default 16) over its actor, message and note sizes
  // on every draw, so `sequence.actorFontSize` never reached the page (the bake printed 16 px).
  assert.equal(at(17.9).fontSize, 17.9);
  assert.equal(engineInitConfig({}).fontSize, undefined);
});

test('a class diagram\'s cardinality labels follow the diagram size and spill their 11 px boxes, not cut by them', () => {
  // Mermaid's `#id .edgeTerminals { font-size: 11px }` printed them at 11 px under a portrait deck's 13.5 px floor
  // once the diagram drew 1:1; a bigger size alone was cut by the 11 px foreignObject (seen, 2026-12-08).
  const size = /\[aria-roledescription="classDiagram"\] \.edgeTerminals \{ font-size: 0\.75em; \}/;
  const spill = /\[aria-roledescription="classDiagram"\] \.edgeTerminals foreignObject \{ overflow: visible; \}/;
  assert.match(CSS, size);
  assert.match(CSS, spill);
  assert.doesNotMatch('[aria-roledescription="classDiagram"] .edgeTerminals { font-size: 11px; }', size);
});

test('a gitGraph commit id is centered in its backing box, whose center is the text\'s y', () => {
  // Mermaid writes the text's baseline at the box's vertical center, so without this the id rode in the box's top half.
  const centered = /\[aria-roledescription="gitGraph"\] text\.commit-label \{ dominant-baseline: central; \}/;
  assert.match(CSS, centered);
  assert.doesNotMatch('[aria-roledescription="gitGraph"] text.commit-label { dominant-baseline: auto; }', centered);
});
