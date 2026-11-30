/**
 * lib/core's CommonJS copies of @laticent/segno-languages/css are the package's code, byte for byte (owner, 2026-11-30,
 * #3596 D3 C). tools/build-segno-grammar.js writes each copy from its source: types stripped by esbuild, module lines
 * rewritten (`cjsCopy`). This test holds two things, each on its own:
 *   - FRESH: each committed copy is what the build writes from the committed source today (build:check holds it too,
 *     through `segno-lib:check`; this keeps it in the unit tier, where a hand edit of a copy is caught first);
 *   - IDENTICAL: with the module lines set aside on both sides (the banner, `require` against `import`, the one
 *     `module.exports` against each `export` keyword), the copy and the source's code are the same bytes. This is read
 *     independently of `cjsCopy`, so a rewrite that changed anything else would fail here even if the build wrote it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const G = require('../../../tools/build-segno-grammar.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const COPIES = [
  { copy: G.CSS_GENERATED, source: G.CSS_PARSER, make: G.generatedCss },
  { copy: G.CSS_TOKENS, source: G.CSS_TOKENS_SOURCE, make: G.generatedCssTokens },
];
const rel = (f) => path.relative(ROOT, f);

/** The source's code as esbuild strips it, without its `import` lines and with each `export ` keyword dropped. */
function sourceCode(ts) {
  const js = esbuild.transformSync(ts, { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code;
  return js
    .split('\n')
    .filter((line) => !line.startsWith('import '))
    .map((line) => line.replace(/^export /, ''))
    .join('\n');
}

/** The copy's code without its banner, its `require` lines and its final `module.exports` line. */
function copyCode(cjs) {
  const lines = cjs.split('\n');
  let k = 0;
  while (lines[k].startsWith('//')) k++;
  const body = lines.slice(k).filter((line) => !/^const \w+ = require\("[^"]+"\);$/.test(line));
  while (body.at(-1) === '') body.pop();
  assert.match(body.at(-1), /^module\.exports = \{ [\w, ]+ \};$/, 'a copy ends with one module.exports line');
  body.pop();
  while (body.at(-1) === '') body.pop();
  return `${body.join('\n')}\n`;
}

/** The first line where `a` and `b` differ, or null. */
function firstDiff(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { line: i + 1, copy: x[i], source: y[i] };
  return null;
}

for (const { copy, source, make } of COPIES) {
  test(`${rel(copy)} is what the build writes from ${rel(source)}`, async () => {
    assert.ok(fs.readFileSync(copy, 'utf8') === (await make()), `${rel(copy)} is stale or hand-edited; run \`npm run segno-lib:build\``);
  });

  test(`${rel(copy)} holds ${rel(source)}'s code byte for byte`, () => {
    const diff = firstDiff(copyCode(fs.readFileSync(copy, 'utf8')), sourceCode(fs.readFileSync(source, 'utf8')));
    assert.equal(diff, null, `first difference: ${JSON.stringify(diff)}`);
  });
}

test('the copy exports exactly what the package entry exports', async () => {
  const cjs = require('../../../lib/core/css-tokens.js');
  const r = await esbuild.build({
    entryPoints: [path.join(ROOT, 'docs/src/lib/segno-markdown/css/index.ts')],
    bundle: true, write: false, format: 'cjs', platform: 'neutral', tsconfigRaw: '{}', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', r.outputFiles[0].text)(mod, mod.exports);
  assert.deepEqual(Object.keys(mod.exports).sort(), Object.keys(cjs).sort());
  // One behavior read through both, as a smoke check that the bundle is the same reader.
  const css = '@import "a.css"; a { background: url( x.png ) } /* url(y) */ b { c: url("z") }';
  assert.deepEqual(mod.exports.cssUrls(css), cjs.cssUrls(css));
  assert.deepEqual(mod.exports.cssImports(css), cjs.cssImports(css));
});

// HARD RULE #34: the comparison can fail. One changed byte in a copy's code, an extra statement, or a dropped one is
// each a difference.
test('a changed copy is caught', () => {
  const text = fs.readFileSync(G.CSS_TOKENS, 'utf8');
  const src = sourceCode(fs.readFileSync(G.CSS_TOKENS_SOURCE, 'utf8'));
  const mutants = [
    text.replace('tokenWork.parses++;', 'tokenWork.parses += 2;'),
    text.replace('module.exports = {', 'globalThis.x = 1;\nmodule.exports = {'),
    text.replace('const isWs = ', 'const isWS = '),
    text.replace(/\nfunction cssCommaParts[\s\S]*?\n}\n/, '\n'),
  ];
  for (const m of mutants) {
    assert.notEqual(m, text, 'the mutation applied');
    assert.notEqual(firstDiff(copyCode(m), src), null);
  }
});
