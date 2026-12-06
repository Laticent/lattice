/**
 * The browser's KaTeX bound: the provider bundle (lib/plugins/math/shared/katex-provider.js) applies the math
 * host's bounds for its output kind (handed in by its build) to every `renderToString` call, last, so neither the engine's stub nor the Studio's compose
 * preview can widen them. A browser has no wall (lib/plugins/host-katex-wall.js is Node only), so this wrapper is the
 * only thing between a hostile formula and an unbounded KaTeX there.
 *
 * The bundle is built here exactly as tools/build-katex-provider.js builds it (esbuild, iife, browser), in memory,
 * and run against a stand-in `window`, so the test holds the real wiring and the vendored KaTeX, not a fake.
 */

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

const ENTRY = path.join(__dirname, '../../../lib/plugins/math/shared/katex-provider.js');

let win;
before(async () => {
  // The bounds as the host's build hands them in (tools/build-katex-provider.js).
  const manifest = require('../../../lib/plugins/math/math.manifest.json');
  const bounds = require('../../../lib/core/output-profiles.js').libraryLimits(manifest.render.output, manifest.limits);
  const out = await esbuild.build({ entryPoints: [ENTRY], bundle: true, format: 'iife', platform: 'browser', target: ['chrome109'], write: false, define: { __LATTICE_LIBRARY_BOUNDS__: JSON.stringify(bounds) } });
  let registered = null;
  win = { __latticeRegisterKatex: (k) => (registered = k) };
  vm.runInNewContext(out.outputFiles[0].text, { window: win, console });
  win.registered = registered;
});

// A caller that asks for MORE than the limits: the bound must win.
const WIDEN = { maxSize: 1e9, maxExpand: 1e9, trust: true, throwOnError: false };

test('the stub and the compose preview are handed the same bounded library', () => {
  assert.ok(win.__latticeKatex, 'the provider leaves the library on window.__latticeKatex');
  assert.equal(win.registered, win.__latticeKatex);
});

test('a huge rule or kern is clamped to maxSize, even when the caller asks for more', () => {
  const k = win.__latticeKatex;
  for (const output of ['html', 'mathml', 'htmlAndMathml']) {
    const rule = k.renderToString('\\rule{1000000em}{1em}', { ...WIDEN, output });
    assert.doesNotMatch(rule, /(width|border-right-width)[=:]"?1000000em/, `${output}: rule`);
    assert.match(rule, /20em/, `${output}: rule clamped to 20em`);
    const kern = k.renderToString('a\\kern1000000em b', { ...WIDEN, output });
    assert.doesNotMatch(kern, /(width|margin-right)[=:]"?1000000em/, `${output}: kern`);
  }
});

test('expansions stop at maxExpand (500), below KaTeX’s default of 1000', () => {
  const k = win.__latticeKatex;
  // 600 expansions: renders under KaTeX's default 1000, errors under the declared 500.
  const src = `\\def\\z{x}${'\\z'.repeat(600)}`;
  assert.match(k.renderToString(src, WIDEN), /Too many expansions/);
  assert.match(k.renderToString('\\def\\a{\\a\\a}\\a', WIDEN), /Too many expansions/);
});

test('trust stays off: a javascript link draws as text, never an anchor', () => {
  const html = win.__latticeKatex.renderToString('\\href{javascript:alert(1)}{click}', WIDEN);
  assert.doesNotMatch(html, /<a\s|href=/);
});
