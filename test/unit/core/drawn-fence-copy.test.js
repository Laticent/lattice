
/**
 * lib/core/remote-ref.js reads the runtime-drawn fences from lib/core/fence-refs.generated.js (`DRAWN`, behind
 * `isDrawnFenceClass`), a require-free leaf the registry build writes beside it, because the code door's sanitizer page
 * can load nothing else (spec/LPM.md §3.4). Its HARD RULE #22 scans (a diagram's remote refs, a code package's diagram
 * classes in lib/core/door-attr.mjs) find a runtime-drawn block by those names, so a fence missing from that table
 * would let a runtime-drawn plugin's fences through unscanned. This holds the table to the registry's
 * `RUNTIME_DRAWN_FENCES`. What each block is read against is test/unit/core/fence-refs.test.js.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isDrawnFenceClass } = require('../../../lib/core/remote-ref.js');
const { RUNTIME_DRAWN_FENCES } = require('../../../lib/plugins/drawn.generated.mjs');

test('remote-ref.js recognizes every fence in the registry\'s RUNTIME_DRAWN_FENCES', () => {
  assert.ok(RUNTIME_DRAWN_FENCES.length > 0, 'the registry names no runtime-drawn fence — this test would check nothing');
  for (const f of RUNTIME_DRAWN_FENCES) {
    assert.equal(isDrawnFenceClass(`language-${f}`), true, `fence-refs.generated.js DRAWN is missing the "${f}" fence`);
  }
});

test('isDrawnFenceClass reads the code class by substring and the bare word, and nothing longer', () => {
  for (const f of RUNTIME_DRAWN_FENCES) {
    assert.equal(isDrawnFenceClass(`hljs language-${f}`), true);
    assert.equal(isDrawnFenceClass(`language-${f}-source`), true, 'the runtime still draws a defanged fence');
    assert.equal(isDrawnFenceClass(f), true);
    assert.equal(isDrawnFenceClass(`a ${f} b`), true);
    assert.equal(isDrawnFenceClass(`${f}x`), false);
  }
  assert.equal(isDrawnFenceClass('language-js'), false);
  assert.equal(isDrawnFenceClass(''), false);
});
