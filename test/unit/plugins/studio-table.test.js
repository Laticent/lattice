/**
 * lib/plugins/studio.generated.mjs: what the Studio and the site show of each plugin, projected from the manifests by
 * tools/build-plugin-registry.js (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.1, §8).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { renderStudio, checkStudioFields } = require('../../../tools/build-plugin-registry.js');

const plugin = (name, contributes, extra = {}) => ({ manifest: { name, contributes, ...extra } });

describe('the Studio table', () => {
  test('projects every fence with its Studio fields, and every inline kind that offers an Insert entry', async () => {
    const { STUDIO_FENCES, STUDIO_INLINE_INSERTS } = await import('../../../lib/plugins/studio.generated.mjs');
    const byTag = Object.fromEntries(STUDIO_FENCES.map((f) => [f.tag, f]));
    assert.deepEqual(Object.keys(byTag).sort(), ['anima', 'functionplot', 'math', 'mermaid']);
    for (const f of STUDIO_FENCES) assert.ok(f.label, `${f.tag} has a label`);
    assert.deepEqual(STUDIO_FENCES.filter((f) => f.insert).map((f) => [f.tag, f.insert.order]).sort((a, b) => a[1] - b[1]), [['mermaid', 1], ['math', 2], ['functionplot', 3]]);
    assert.deepEqual(byTag.functionplot.aliases, ['latticeplot']);
    assert.deepEqual(STUDIO_FENCES.filter((f) => f.drawn).map((f) => f.tag).sort(), ['functionplot', 'mermaid']);
    assert.deepEqual([...STUDIO_INLINE_INSERTS].sort((a, b) => a.order - b.order).map((k) => k.kind), ['pill', 'spark', 'avatar', 'icon', 'check']);
    assert.ok(Object.isFrozen(STUDIO_FENCES) && Object.isFrozen(STUDIO_FENCES[0]) && Object.isFrozen(STUDIO_INLINE_INSERTS));
  });

  test('a fence with no Studio fields projects them as null (one row shape), and `drawn` follows the browser half', () => {
    const text = renderStudio([
      plugin('a', { fences: { a: { body: 'json' } } }),
      plugin('b', { fences: { b: { body: 'text' } }, hydrate: {} }),
      plugin('c', { fences: { c: { body: 'text', as: 'code' } } }, { render: { exec: { hydrate: 'pass' } } }),
    ]);
    assert.match(text, /tag: "a", plugin: "a", body: "json", aliases: \/\* @__PURE__ \*\/ Object\.freeze\(\[\]\), drawn: null, label: null, layout: null, note: null, insert: null \}/);
    assert.match(text, /tag: "b".*drawn: "browser"/);
    assert.match(text, /tag: "c".*drawn: "pass"/);
    assert.doesNotMatch(text, /hint|starter/);
  });

  test('refuses a layout that names no component, and an Insert entry with no label', () => {
    const problems = checkStudioFields([
      plugin('a', { fences: { a: { body: 'json', label: 'A', editor: { layout: 'no-such-layout' }, insert: { order: 1, hint: 'h', icon: 'tag', starter: 's', layout: 'diagram' } } } }),
      plugin('b', { fences: { b: { body: 'json', insert: { order: 1, hint: 'h', icon: 'tag', starter: 's' } } } }),
      plugin('c', { inline: { c: { named: true, insert: { order: 1, hint: 'h', icon: 'tag' } } } }),
    ]);
    assert.deepEqual(problems, [
      'plugin "a" fence "a": editor.layout "no-such-layout" names no component in lib/components',
      'plugin "b" fence "b": `insert` and `editor` need a `label`',
      'plugin "c" inline kind "c": `insert` needs a `label`',
    ]);
  });

  test('refuses `assets` that name no vendor key, a styles key that is not one .css, a fonts key that is not a directory, or no marks', () => {
    const vendor = { css: { file: 'vendor/x/x.min.css' }, fonts: { file: 'vendor/x/fonts/' }, js: { file: 'vendor/x/x.js' } };
    const at = (assets) => checkStudioFields([{ manifest: { name: 'p', contributes: {}, vendor, assets } }]);
    assert.deepEqual(at({ styles: ['css'], fonts: 'fonts', when: 'used', marks: ['x'] }), []);
    assert.deepEqual(at({ styles: ['nope'], when: 'used', marks: ['x'] }), ['plugin "p": assets names vendor key "nope", which its vendor block does not hold']);
    assert.deepEqual(at({ styles: ['js'], when: 'used', marks: ['x'] }), ['plugin "p": assets.styles "js" must be one .css file']);
    assert.deepEqual(at({ fonts: 'css', when: 'used', marks: ['x'] }), ['plugin "p": assets.fonts "css" must be a directory']);
    assert.deepEqual(at({ styles: ['css'], when: 'used' }), ['plugin "p": assets needs `marks`, the output classes that say a document holds the plugin']);
  });

  test('projects each asset at its vendor path less `vendor/`, the address the site serves', async () => {
    const { STUDIO_ASSETS } = await import('../../../lib/plugins/assets.generated.mjs');
    assert.deepEqual(STUDIO_ASSETS.map((a) => ({ ...a, styles: [...a.styles], marks: [...a.marks] })), [{ plugin: 'math', styles: ['katex/katex.min.css'], fonts: 'katex/fonts/', faces: 'KaTeX_', when: 'used', marks: ['katex'], library: 'katex', script: 'lattice-katex.js' }]);
  });

  test('the shipped plugins pass those checks', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = path.join(__dirname, '../../../lib/plugins');
    const ordered = fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('_') && fs.existsSync(path.join(dir, e.name, `${e.name}.manifest.json`)))
      .map((e) => ({ manifest: JSON.parse(fs.readFileSync(path.join(dir, e.name, `${e.name}.manifest.json`), 'utf8')) }));
    assert.deepEqual(checkStudioFields(ordered), []);
  });
});
