/**
 * THE STUDIO'S BOOT READS THREE SMALL MODULES, NEVER THE LINT CORE (engineering/decisions/2026-12-19-studio-lighthouse.md,
 * task 4). The pane map reads lib/authoring/pane-split.mjs, the title field lib/authoring/title-guess.mjs, and the pill
 * editor's kernels (esm/inline-editors.js) lib/authoring/pill-fit.js. Each is still the lint core's own code: lint-core.js
 * re-exports the same function objects, so `lattice lint`, the map and the field cannot drift (HARD RULES #1, #7). And
 * none of them may reach lint-core.js, or the 256 KB the split took off the main thread comes back.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '../../..');
const core = require('../../../lib/authoring/lint-core.js');
const slideTitles = require('../../../lib/authoring/slide-titles.js');
const paneSplit = require('../../../lib/authoring/pane-split.mjs');
const titleGuess = require('../../../lib/authoring/title-guess.mjs');
const pillFit = require('../../../lib/authoring/pill-fit.js');
const { assertLintParserIsolated } = require('../../../tools/build-playground.js');

test('lint-core re-exports the split modules\' own functions: one source', () => {
  assert.equal(core.paneSplitLine, paneSplit.paneSplitLine);
  assert.equal(core.paneStarts, paneSplit.paneStarts);
  assert.equal(core.titleGuess, titleGuess.titleGuess);
  assert.equal(core.titleFallback, titleGuess.titleFallback);
  assert.equal(slideTitles.titleGuess, titleGuess.titleGuess);
  assert.equal(slideTitles.titleFallback, titleGuess.titleFallback);
  assert.equal(core.pillIsCrowded, pillFit.pillIsCrowded);
  assert.equal(core.pillFitsShape, pillFit.pillFitsShape);
});

test('the pane split still splits: a story deck splits a columns slide at its second pane, a 16:9 deck keeps two that fit', () => {
  const slide = '<!-- @meta{columns} -->\n\n## Two panes\n\n<!-- @meta{pane=list} -->\n\n- One\n- Two\n\n<!-- @meta{pane=list} -->\n\n- Three\n- Four';
  assert.equal(paneSplit.paneSplitLine(slide, '---\nsize: story\n---\n'), 9);
  assert.equal(paneSplit.paneSplitLine(slide, '---\npalette: indaco\n---\n'), -1);
  assert.deepEqual(paneSplit.paneStarts(slide), [4, 9]);
  assert.equal(paneSplit.deckFamily('---\nsize: story\n---\n'), 'tall');
});

test('the title guess still guesses: an attribution, then the last step', () => {
  assert.equal(titleGuess.titleGuess('> The signal was there.\n\n— Mara Okafor', { layout: 'quote' }), 'Mara Okafor');
  assert.equal(titleGuess.titleGuess('', { layout: 'big-number', fallback: titleGuess.titleFallback('big-number', 3) }), 'Big number · slide 3');
});

for (const rel of ['lib/authoring/pane-split.mjs', 'lib/authoring/title-guess.mjs', 'lib/authoring/pill-fit.js', 'lib/authoring/inline-editors.js']) {
  test(`${rel} does not reach lint-core.js`, async () => {
    const r = await esbuild.build({ entryPoints: [path.join(ROOT, rel)], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', logLevel: 'silent', external: ['markdown-it', '@laticent/*'] });
    const reached = Object.keys(r.metafile.inputs).filter((k) => k.endsWith('lib/authoring/lint-core.js'));
    assert.deepEqual(reached, [], `${rel} bundles lint-core.js`);
  });
}

test('the build refuses an inline-editors entry that reaches lint-core.js', () => {
  const fake = (inlineImports) => ({
    inputs: {
      'lattice-lint:lint': { imports: [{ path: 'lint-boundary-parser:lib/core/boundary-parser.mjs' }] },
      'lint-boundary-parser:lib/core/boundary-parser.mjs': { imports: [] },
      'lib/authoring/inline-editors.js': { imports: inlineImports },
      'lib/authoring/lint-core.js': { imports: [] },
      'lib/authoring/pill-fit.js': { imports: [] },
    },
  });
  assert.doesNotThrow(() => assertLintParserIsolated(fake([{ path: 'lib/authoring/pill-fit.js' }])));
  assert.throws(() => assertLintParserIsolated(fake([{ path: 'lib/authoring/lint-core.js' }])), /inline-editors\.js reaches lint-core\.js/);
});
