/**
 * lib/core's CommonJS copies of @laticent/segno-languages/css and /html are the package's code, byte for byte (owner,
 * 2026-11-30, #3596 D3 C; /html by D4). tools/build-segno-grammar.js writes each copy from its source: types stripped by esbuild, module lines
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
  { copy: G.HTML_GENERATED, source: G.HTML_PARSER, make: G.generatedHtml },
  { copy: G.HTML_READER, source: G.HTML_READER_SOURCE, make: G.generatedHtmlReader },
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
    entryPoints: [path.join(ROOT, 'docs/src/lib/segno-languages/css/index.ts')],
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

test('the HTML copies read what the package entry reads', async () => {
  const { makeScanHtml } = require('../../../lib/core/html-ref-reader.js');
  const scan = makeScanHtml(require('../../../lib/core/html-ref.generated.js'));
  const r = await esbuild.build({
    entryPoints: [path.join(ROOT, 'docs/src/lib/segno-languages/html/index.ts')],
    bundle: true, write: false, format: 'cjs', platform: 'neutral', tsconfigRaw: '{}', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', r.outputFiles[0].text)(mod, mod.exports);
  for (const html of ['<p>a<!-- x --><style>b<!--c--></style><img src=x>', '<div title="<style>x</style>">', '<svg><style>.a{}</style></svg><!--z']) {
    assert.deepEqual(mod.exports.scanHtml(html), scan(html), html);
  }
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

// The same, for the HTML reader's copy (#3596 D4): a dropped comment, a changed test, a renamed binding.
test('a changed HTML reader copy is caught', () => {
  const text = fs.readFileSync(G.HTML_READER, 'utf8');
  const src = sourceCode(fs.readFileSync(G.HTML_READER_SOURCE, 'utf8'));
  const mutants = [
    text.replace(/comments\.push\(\{ from: \w+, to: closed \}\);/, ''),
    text.replace('if (t.name === "select") flag(', 'if (t.name === "option") flag('),
    text.replace(/\bconst RAW_TEXT\b/, 'const RAW_TEXTS'),
  ];
  for (const m of mutants) {
    assert.notEqual(m, text, 'the mutation applied');
    assert.notEqual(firstDiff(copyCode(m), src), null);
  }
});

// The front-matter fence (@laticent/segno-languages/front-matter). Its copy is an ES module that imports nothing, so it
// carries its parser inlined where the source imports it: the copy is the banner, the parser bound to `fenceGrammar`,
// then the driver's code.
const FENCE_PARSER_OPEN = '// biome-ignore format: generated\nconst fenceGrammar = (() => {\n';
const FENCE_PARSER_CLOSE = '\nreturn { parse };\n})();\n';

/** The fence copy's two parts: the inlined parser's code and the driver's code, each read independently of the build. */
function fenceCopyParts(text) {
  const from = text.indexOf(FENCE_PARSER_OPEN);
  const to = text.indexOf(FENCE_PARSER_CLOSE);
  assert.ok(from > 0 && to > from, 'the copy inlines its parser as `fenceGrammar`');
  assert.ok(text.slice(0, from).split('\n').every((l) => l === '' || l.startsWith('//')), 'only the banner comes before the parser');
  const parser = text.slice(from + FENCE_PARSER_OPEN.length, to).replace('\nfunction parse(', '\nexport function parse(');
  return { parser: `${parser}\n`, driver: text.slice(to + FENCE_PARSER_CLOSE.length).replace(/^\n+/, '') };
}

/** The fence parser's source as plain code: types stripped, the one export kept. */
const fenceParserCode = (ts) => esbuild.transformSync(ts, { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code;
/** The fence driver's source as plain code: types stripped, its one import (the parser) left out. */
const fenceDriverCode = (ts) => esbuild.transformSync(ts, { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code.split('\n').filter((l) => !l.startsWith('import ')).join('\n');

test(`${rel(G.FM_FENCE)} is what the build writes from ${rel(G.FM_FENCE_SOURCE)}`, async () => {
  assert.ok(fs.readFileSync(G.FM_FENCE_PARSER, 'utf8') === (await G.generatedFrontMatterFenceParser()), `${rel(G.FM_FENCE_PARSER)} is stale; run \`npm run segno-lib:build\``);
  assert.ok(fs.readFileSync(G.FM_FENCE, 'utf8') === (await G.generatedFrontMatterFence()), `${rel(G.FM_FENCE)} is stale or hand-edited; run \`npm run segno-lib:build\``);
});

test(`${rel(G.FM_FENCE)} holds the package's fence parser and driver byte for byte`, () => {
  const { parser, driver } = fenceCopyParts(fs.readFileSync(G.FM_FENCE, 'utf8'));
  // The biome note the build puts before a control-character class is the copy's only addition to the parser's code.
  const plain = parser.replace(/^\/\/ biome-ignore lint\/suspicious\/noControlCharactersInRegex: .*\n/gm, '');
  assert.equal(firstDiff(plain, fenceParserCode(fs.readFileSync(G.FM_FENCE_PARSER, 'utf8'))), null);
  assert.equal(firstDiff(driver, fenceDriverCode(fs.readFileSync(G.FM_FENCE_SOURCE, 'utf8'))), null);
});

test('the fence copy exports exactly what the package entry exports, and reads the same block', async () => {
  const copy = await import('../../../lib/core/front-matter-fence.mjs');
  const r = await esbuild.build({
    entryPoints: [path.join(ROOT, 'docs/src/lib/segno-languages/front-matter/index.ts')],
    bundle: true, write: false, format: 'cjs', platform: 'neutral', tsconfigRaw: '{}', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', r.outputFiles[0].text)(mod, mod.exports);
  assert.deepEqual(Object.keys(mod.exports).sort(), Object.keys(copy).sort());
  for (const src of ['---\na: 1\n---\nbody', '---\r\na: 1\r\n---\r\n', '---\ra\r---', '--- \na\n---\n', 'x\n---\n']) {
    assert.deepEqual(mod.exports.frontMatterFence(src), copy.frontMatterFence(src), JSON.stringify(src));
  }
});

// HARD RULE #34: the fence comparison can fail, in the parser and in the driver.
test('a changed fence copy is caught', () => {
  const text = fs.readFileSync(G.FM_FENCE, 'utf8');
  const parserSrc = fenceParserCode(fs.readFileSync(G.FM_FENCE_PARSER, 'utf8'));
  const driverSrc = fenceDriverCode(fs.readFileSync(G.FM_FENCE_SOURCE, 'utf8'));
  const mutants = [
    text.replace('const closeEnd = buf[6];', 'const closeEnd = buf[5];'),
    text.replace('if (text[i + 1] === "\\n") i++;', ''),
    text.replace('s.indexOf("\\n---", from)', 's.indexOf("\\n--", from)'),
  ];
  for (const m of mutants) {
    assert.notEqual(m, text, 'the mutation applied');
    const { parser, driver } = fenceCopyParts(m);
    const plain = parser.replace(/^\/\/ biome-ignore lint\/suspicious\/noControlCharactersInRegex: .*\n/gm, '');
    assert.ok(firstDiff(plain, parserSrc) !== null || firstDiff(driver, driverSrc) !== null);
  }
});
