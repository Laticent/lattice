/**
 * function-plot's axis numbers name the chart voice themselves (--chart-text-face, typography.md § Type sets).
 *
 * d3's axis writes `font-family="sans-serif"` on each axis group. That presentation attribute beats
 * the family the tick text would inherit from `.function-plot`, so the numbers took the machine's
 * default sans, which another machine resolves differently, and Chrome rasterized them into the PDF:
 * every function-plot golden drifted by about 0.2% a page off the CI runner. Only a rule that matches
 * the tick `text` itself wins over that attribute, so this pins one (function-plot.styles.css).
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const postcss = require('postcss');

const CSS = path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'function-plot', 'function-plot.styles.css');

test('a rule on the tick text itself sets the chart voice, so d3\'s sans-serif attribute never wins', () => {
  const root = postcss.parse(fs.readFileSync(CSS, 'utf8'));
  const families = [];
  root.walkRules((rule) => {
    if (!rule.selectors.some((s) => /\.tick\s+text\s*$/.test(s))) return;
    rule.walkDecls('font-family', (d) => families.push(d.value));
  });
  assert.deepEqual(families, ['var(--chart-text-face)']);
});
