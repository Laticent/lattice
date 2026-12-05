/**
 * lib/plugins/plugin-assets.mjs: a plugin's document assets beside the runtime, read from the manifests' `assets`
 * (spec/LPM.md §12, 0.15-draft), so no page threads a plugin's stylesheet URL by hand.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

describe('pluginAssets', async () => {
  const { pluginAssets, pluginAssetsUsed, pluginStyleUrls, pluginStyleLinks, holdsMarks } = await import('../../../lib/plugins/plugin-assets.mjs');
  const RUNTIME = '/lattice/playground/v/abc123/lattice-runtime.js?x=1#y';

  test('derives each asset beside the runtime, at the path the site has always served', () => {
    assert.deepEqual(pluginAssets(RUNTIME), [{ plugin: 'math', styleUrls: ['/lattice/playground/v/abc123/katex/katex.min.css'], fontBase: '/lattice/playground/v/abc123/katex/fonts/' }]);
    assert.deepEqual(pluginStyleUrls('https://h.example/pg/lattice-runtime.js'), ['https://h.example/pg/katex/katex.min.css']);
  });

  test('with markup, only the plugins whose output it holds', () => {
    assert.deepEqual(pluginStyleUrls(RUNTIME, '<p><span class="katex"><span class="katex-mathml">x</span></span></p>'), ['/lattice/playground/v/abc123/katex/katex.min.css']);
    assert.deepEqual(pluginStyleUrls(RUNTIME, "<div class='katex-display'>x</div>"), ['/lattice/playground/v/abc123/katex/katex.min.css']);
    assert.deepEqual(pluginStyleUrls(RUNTIME, '<p>the word katex in prose</p>'), []);
    assert.deepEqual(pluginStyleUrls(RUNTIME, '<p class="xkatex my-katex">x</p>'), []);
    assert.deepEqual(pluginStyleUrls(RUNTIME, ''), []);
  });

  test('a deck can carry the plugin names it uses, so a section patch without them keeps their sheets', () => {
    assert.deepEqual(pluginAssetsUsed('<span class="katex">x</span><p>y</p>'), ['math']);
    assert.deepEqual(pluginAssetsUsed('<p>y</p>'), []);
    assert.deepEqual(pluginStyleUrls(RUNTIME, ['math']), ['/lattice/playground/v/abc123/katex/katex.min.css']);
    assert.deepEqual(pluginStyleUrls(RUNTIME, []), []);
  });

  test('no runtime URL means no assets, never a guess', () => {
    assert.deepEqual(pluginAssets('', '<span class="katex">x</span>'), []);
    assert.equal(pluginStyleLinks(undefined, '<span class="katex">x</span>'), '');
  });

  test('a link tag is attribute-escaped', () => {
    assert.equal(pluginStyleLinks('/a"b/lattice-runtime.js', '<span class="katex">x</span>'), '<link rel="stylesheet" href="/a&#34;b/katex/katex.min.css">');
  });

  test('holdsMarks reads a class word, not a substring', () => {
    assert.equal(holdsMarks('<b class="a katex b">', ['katex']), true);
    assert.equal(holdsMarks('<b data-x="katex">', ['katex']), false);
    assert.equal(holdsMarks('<b class="a">', []), false);
  });
});
