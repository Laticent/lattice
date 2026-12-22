/**
 * Page → authored slide, from each page's `data-split-run` (lib/core/auto-split.js). A split slide's pages share one
 * run and sit together; an untouched slide has none. Fit grace reads this map off the fit report to tell which one-slide
 * trial each page of a joined trial deck came from (lib/cli/fit-grace.js stillClipAlone), so a wrong map names the
 * wrong slide.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { authoredIndexOfRuns, authoredIndexPerPage } = require('../../../lib/core/auto-split');

test('untouched slides count one each; a split slide counts once across its pages', () => {
  assert.deepEqual(authoredIndexOfRuns([null, 'a', 'a', 'a', null, 'b', 'b']), [1, 2, 2, 2, 3, 4, 4]);
});
test('two split slides in a row are told apart by their runs', () => {
  assert.deepEqual(authoredIndexOfRuns(['a', 'a', 'b', 'b', 'b']), [1, 1, 2, 2, 2]);
});
test('no pages, no map', () => assert.deepEqual(authoredIndexOfRuns([]), []));
test('the HTML reader gives the same map as the run reader', () => {
  const tag = (run) => (run ? `<section data-split-run="${run}"` : '<section');
  const runs = [null, 'x', 'x', null, 'y', 'y', 'z'];
  assert.deepEqual(authoredIndexPerPage(runs.map((r) => ({ openTag: tag(r) }))), authoredIndexOfRuns(runs));
});
