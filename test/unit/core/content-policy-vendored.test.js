/**
 * The vendored-script allowlist a sample slide may load (lib/core/content-policy.js) holds each plugin library's
 * entries as a GENERATED region written from the manifests (tools/build-plugin-registry.js `renderContentPolicy`,
 * #3666 S8). This pins what the region holds, and shows the region follows the manifest: drop a library's
 * `exportName` or move its vendored file and the rendered policy changes, so the pin below would fail.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { VENDORED_SCRIPTS, isVendoredScript } = require('../../../lib/core/content-policy.js');
const { build, renderContentPolicy } = require('../../../tools/build-plugin-registry.js');

const ROOT = path.join(__dirname, '../../..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.manifest.json'), 'utf8'));
const shipped = (manifest = MANIFEST) => renderContentPolicy([{ folder: 'mermaid', manifest }]);

describe('the vendored-script allowlist, generated from the manifests', () => {
  test('pinned: the kit names and the two library paths, as exact strings', () => {
    for (const name of ['mermaid-v11-min.js', 'mermaid-v11.min.js']) assert.ok(VENDORED_SCRIPTS.includes(name), name);
    for (const ref of ['mermaid-v11-min.js', '../dist/mermaid-v11.min.js', 'node_modules/mermaid/dist/mermaid.min.js', 'lib/plugins/mermaid/vendor/mermaid.min.js']) {
      assert.equal(isVendoredScript(ref), true, ref);
    }
    // Exact strings, never a pattern: a near-miss name or path stays out. A payload library no kit ships by name
    // (function-plot) never joins either, so vendoring a library does not widen the list.
    for (const ref of ['mermaid.min.js', 'mermaid-v12-min.js', 'node_modules/mermaid/dist/mermaid.js', 'lib/plugins/mermaid/vendor/mermaid.js', 'node_modules/function-plot/dist/function-plot.js', 'lib/plugins/function-plot/vendor/function-plot.js']) {
      assert.equal(isVendoredScript(ref), false, ref);
    }
  });

  test('the committed policy is what every shipped manifest renders', async () => {
    const [, text] = (await build()).files.find(([file]) => file.endsWith(path.join('lib', 'core', 'content-policy.js')));
    assert.equal(fs.readFileSync(path.join(ROOT, 'lib/core/content-policy.js'), 'utf8'), text);
  });

  test('the region follows the manifest: no exportName, no kit name; a moved file, a moved path', () => {
    const noExport = structuredClone(MANIFEST);
    delete noExport.payload.mermaid.exportName;
    const a = shipped(noExport);
    assert.ok(!a.includes("'mermaid-v11-min.js'"), 'the kit name left with the field');
    assert.ok(!a.includes("'mermaid-v11.min.js'"), 'and its old spelling with it');
    const moved = structuredClone(MANIFEST);
    moved.payload.mermaid.vendored.file = 'vendor/mermaid.next.js';
    const b = shipped(moved);
    assert.ok(b.includes("'lib/plugins/mermaid/vendor/mermaid.next.js'") && !b.includes("'lib/plugins/mermaid/vendor/mermaid.min.js'"), 'the vendored path follows the file');
  });
});
