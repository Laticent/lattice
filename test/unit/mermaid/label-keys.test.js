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

const GANTT_AXIS = /\[aria-roledescription="gantt"\] :is\(g\.grid, g\.grid text\) \{ font-size: inherit; \}/;

test('a gantt\'s axis group and tick text inherit the diagram size over d3\'s font-size attribute', () => {
  assert.match(CSS, GANTT_AXIS);
});

test('the failing arms: a rule on the tick text alone, or a relative size, is caught', () => {
  // `1em` on the text resolves against the axis group's 10 px attribute, so it printed 10 px (measured 2026-12-08).
  assert.doesNotMatch('[aria-roledescription="gantt"] .tick text { font-size: 1em; }', GANTT_AXIS);
  assert.doesNotMatch('[aria-roledescription="gantt"] :is(g.grid, g.grid text) { font-size: 1em; }', GANTT_AXIS);
});
