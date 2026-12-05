#!/usr/bin/env node
/**
 * build-segno-grammar — write the parsers Segno's code generator makes from a grammar.
 *
 *   docs/src/lib/segno/notation-grammar.ts  (the notation, as data)
 *     →  docs/src/lib/segno/notation.generated.ts  (straight-line TypeScript, committed)
 *     →  docs/src/lib/segno/notation-plain.generated.ts  (the plain-record subset, `restrict`ed, committed)
 *   lib/core/flowchart-row-grammar.js  (the flowchart row, as data; Segno phase 3b)
 *     →  lib/core/flowchart-row.generated.js  (the same, as CommonJS for lib/, committed)
 *   docs/src/lib/segno-languages/css/grammar.ts  (@laticent/segno-languages/css: the tokens a web-reference scan reads,
 *   Segno R2, and every token, Segno P5)
 *     →  docs/src/lib/segno-languages/css/parser.generated.ts  (one parser with both entries, committed)
 *     →  lib/core/css-ref.generated.js  (a CommonJS copy of that parser for lib/, committed)
 *   docs/src/lib/segno-languages/css/tokens.ts  (the tokenizer that drives the parser, hand-written)
 *     →  lib/core/css-tokens.js  (a CommonJS copy for lib/, committed)
 *   docs/src/lib/segno-languages/html/grammar.ts  (@laticent/segno-languages/html: the HTML tokens a web-reference scan
 *   reads; Segno R3, moved into the package by #3596 D4)
 *     →  docs/src/lib/segno-languages/html/parser.generated.ts  (committed)
 *     →  lib/core/html-ref.generated.js  (a CommonJS copy of that parser for lib/, committed)
 *   docs/src/lib/segno-languages/html/reader.ts  (`scanHtml`'s reader over that parser, hand-written)
 *     →  lib/core/html-ref-reader.js  (a CommonJS copy for lib/, committed)
 *   lib/core/list-text-grammar.js  (leading markers, matrix-grid cells, `_track`; Segno phase 3)
 *     →  lib/core/list-text.generated.js  (the same, as CommonJS for lib/, committed)
 *   lib/core/front-matter-grammar.js  (a deck's front-matter YAML lines; the register grammar)
 *     →  the generated region of lib/core/front-matter-keys.mjs  (the line rule's parser, inside its driver)
 *   docs/src/lib/segno-languages/front-matter/grammar.ts  (@laticent/segno-languages/front-matter: where the block ends)
 *     →  docs/src/lib/segno-languages/front-matter/fence.generated.ts  (the fence parser, committed)
 *   docs/src/lib/segno-languages/front-matter/fence.ts  (the driver, hand-written) and that parser
 *     →  lib/core/front-matter-fence.mjs  (one import-free ES module copy of both for lib/, committed)
 *
 * The front-matter parsers are written INTO their drivers, not into files of their own, because both drivers must stay
 * ES modules that import nothing (the key reader's into a marked region; the fence's copy inlines its parser): CommonJS readers require them, a required ES module that
 * imports anything fails under Playwright's loader, and a CommonJS driver that requires a parser is a require chain
 * the docs dev server's shim refuses (docs/src/plugins/vite-cjs-lib-dev.mjs). The region is wrapped in a function, so
 * the generated names never meet the driver's.
 *
 * The CSS and HTML copies (owner, 2026-11-30, #3596 D3 C; the HTML ones by D4, 2026-12-01). The package is the source and lib/core reads a copy, because CommonJS
 * lib/ cannot load an ES module safely here: Node 24 refuses to `require` an ES module while an `import` of it is still
 * loading (#3294), and workspace libraries ship ES modules only (tools/lib/build-workspace-lib.js). Each copy is its
 * source with the types stripped and the module lines rewritten, nothing else (`cjsCopy`);
 * test/unit/core/segno-languages-copies.test.js holds that byte for byte, and `--check` fails on a stale copy.
 *
 * The flowchart row and the list text are Lattice's grammars, not Segno's, so their parsers live
 * in lib/core beside the readers that walk them (`splitRow` in flowchart-grammar.js; the check registry,
 * matrix-grid-cells.js and track-spec.js). They are plain JavaScript because lib/ is CommonJS that
 * runs untranspiled in Node and is bundled as-is for the browser.
 *
 * The generated files are SOURCE: the docs site and Vitest import it, so git tracks it and
 * build:check must compare it. That is why this is its own step rather than part of
 * build-segno-lib.js: the library build writes only the gitignored dist/, and a step whose
 * write set mixes a tracked file with an ignored one can be classified neither way
 * (test/unit/tools/uncommitted-steps.test.js). The library build refuses to run on a stale
 * generated file, so the two cannot disagree.
 *
 * The grammar is compiled by Segno's own code generator (codegen.ts), bundled on the fly with
 * esbuild — the same toolchain the library build uses — and run in-process.
 *
 * Flags:
 *   --check    Fail (exit 1) if the committed file differs from what the grammar generates.
 *   --silent   Suppress the success log line.
 *
 * Design: engineering/decisions/2026-09-28-segno-unified-inline-notation.md § The engine.
 */
const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const LIB_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'segno');
const GENERATED = path.join(LIB_DIR, 'notation.generated.ts');
const PLAIN_GENERATED = path.join(LIB_DIR, 'notation-plain.generated.ts');
const ROW_GENERATED = path.join(ROOT, 'lib', 'core', 'flowchart-row.generated.js');
const BANNER =
  "// Generated by tools/build-segno-grammar.js from notation-grammar.ts with Segno's code generator\n" +
  '// (codegen.ts). DO NOT EDIT — change the grammar and run `npm run segno-lib:build`.\n\n';
const PLAIN_BANNER =
  "// Generated by tools/build-segno-grammar.js from notation-grammar.ts's plainRecordSpec with Segno's\n" +
  '// code generator (codegen.ts). DO NOT EDIT — change the grammar and run `npm run segno-lib:build`.\n\n';
const LIST_GENERATED = path.join(ROOT, 'lib', 'core', 'list-text.generated.js');
const CSS_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'segno-languages', 'css');
const CSS_PARSER = path.join(CSS_DIR, 'parser.generated.ts');
const CSS_TOKENS_SOURCE = path.join(CSS_DIR, 'tokens.ts');
const CSS_GENERATED = path.join(ROOT, 'lib', 'core', 'css-ref.generated.js');
const CSS_TOKENS = path.join(ROOT, 'lib', 'core', 'css-tokens.js');
const CSS_READER_PAGE = path.join(ROOT, 'lib', 'export', 'css-reader-page.generated.js');
const HTML_GENERATED = path.join(ROOT, 'lib', 'core', 'html-ref.generated.js');
const HTML_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'segno-languages', 'html');
const HTML_PARSER = path.join(HTML_DIR, 'parser.generated.ts');
const HTML_READER_SOURCE = path.join(HTML_DIR, 'reader.ts');
const HTML_READER = path.join(ROOT, 'lib', 'core', 'html-ref-reader.js');
const FM_KEYS = path.join(ROOT, 'lib', 'core', 'front-matter-keys.mjs');
const FM_FENCE = path.join(ROOT, 'lib', 'core', 'front-matter-fence.mjs');
const FM_DIR = path.join(ROOT, 'docs', 'src', 'lib', 'segno-languages', 'front-matter');
const FM_FENCE_PARSER = path.join(FM_DIR, 'fence.generated.ts');
const FM_FENCE_SOURCE = path.join(FM_DIR, 'fence.ts');
const FM_FENCE_TS_BANNER =
  "// Generated by tools/build-segno-grammar.js from grammar.ts with Segno's code generator (docs/src/lib/segno/codegen.ts).\n" +
  '// DO NOT EDIT — change the grammar and run `npm run segno-lib:build`. lib/core/front-matter-fence.mjs carries a copy.\n\n';
const FM_FENCE_BANNER =
  '// A copy of docs/src/lib/segno-languages/front-matter/fence.ts and its parser, fence.generated.ts\n' +
  '// (@laticent/segno-languages/front-matter), written by tools/build-segno-grammar.js as one ES module that imports\n' +
  '// nothing: CommonJS readers require it, and a required ES module that imports another fails under Playwright\'s\n' +
  '// loader. Types stripped, the import of the parser replaced by the parser itself. DO NOT EDIT — change the source and\n' +
  '// run `npm run segno-lib:build`. The documentation is in the source.\n';
const libBanner = (from, readers) =>
  `// Generated by tools/build-segno-grammar.js from lib/core/${from} with Segno's code\n` +
  '// generator (docs/src/lib/segno/codegen.ts). DO NOT EDIT — change the grammar and run\n' +
  `// \`npm run segno-lib:build\`. ${readers}\n`;
const ROW_BANNER = libBanner('flowchart-row-grammar.js', '`splitRow` in flowchart-grammar.js reads it.');
// The CSS parser scans for control characters (a NUL is CSS input like any other), which biome's regex rule flags.
const copyBanner = (from, readers) =>
  `// A CommonJS copy of docs/src/lib/segno-languages/css/${from} (@laticent/segno-languages/css), written by\n` +
  '// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —\n' +
  `// change the source and run \`npm run segno-lib:build\`. ${readers}\n`;
const CSS_TS_BANNER =
  "// Generated by tools/build-segno-grammar.js from grammar.ts with Segno's code generator (docs/src/lib/segno/codegen.ts).\n" +
  '// DO NOT EDIT — change the grammar and run `npm run segno-lib:build`. lib/core/css-ref.generated.js is its CommonJS copy.\n\n';
const CSS_BANNER = `// biome-ignore-all lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other\n${copyBanner('parser.generated.ts', '`cssRefSpans` in remote-ref.js reads its `top` entry, the tokenizer in css-tokens.js its `sheet` entry.')}`;
const CSS_TOKENS_BANNER = copyBanner('tokens.ts', 'The documentation is in the source.');
const HTML_TS_BANNER =
  "// Generated by tools/build-segno-grammar.js from grammar.ts with Segno's code generator (docs/src/lib/segno/codegen.ts).\n" +
  '// DO NOT EDIT — change the grammar and run `npm run segno-lib:build`. lib/core/html-ref.generated.js is its CommonJS copy.\n\n';
const htmlCopyBanner = (from, readers) =>
  `// A CommonJS copy of docs/src/lib/segno-languages/html/${from} (@laticent/segno-languages/html), written by\n` +
  '// tools/build-segno-grammar.js: the source with its types stripped and its module lines rewritten. DO NOT EDIT —\n' +
  `// change the source and run \`npm run segno-lib:build\`. ${readers}\n`;
const HTML_BANNER = `// biome-ignore-all lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other\n${htmlCopyBanner('parser.generated.ts', '`scanHtml` in remote-ref.js reads it, through html-ref-reader.js.')}`;
const HTML_READER_BANNER = htmlCopyBanner('reader.ts', 'The documentation is in the source.');
const LIST_BANNER = libBanner('list-text-grammar.js', 'The checks plugin\'s leading.js, matrix-grid-cells.js, track-spec.js and cell-marker-edit.mjs read it.');

/** Segno's code generator and the Segno API, bundled from source and loaded in-process. */
async function segnoSource() {
  const r = await esbuild.build({
    stdin: {
      contents:
        "export { generate, kindsOf } from './codegen.ts'; export { notationSpec, plainRecordSpec } from './notation-grammar.ts'; export * from './index.ts'; export { makeCssGrammar } from '../segno-languages/css/grammar.ts'; export { makeFrontMatterFenceGrammar } from '../segno-languages/front-matter/grammar.ts'; export { makeHtmlGrammar } from '../segno-languages/html/grammar.ts';",
      resolveDir: LIB_DIR,
      loader: 'ts',
    },
    bundle: true, write: false, format: 'cjs', platform: 'node', tsconfigRaw: '{}', logLevel: 'silent',
  });
  const mod = { exports: {} };
  new Function('module', 'exports', r.outputFiles[0].text)(mod, mod.exports);
  return mod.exports;
}

/** The source the notation grammar generates today. */
async function generatedNotation() {
  const S = await segnoSource();
  return S.generate(S.notationSpec, { banner: BANNER });
}

/**
 * The plain-record parser plainRecordSpec generates today. Its node kinds are numbered as the full
 * parser numbers them (the `kinds` seed, codegen.ts `kindsOf`), because
 * schema.ts's fast bind walks either parser's tree with one table.
 */
async function generatedPlain() {
  const S = await segnoSource();
  return S.generate(S.plainRecordSpec, { banner: PLAIN_BANNER, kinds: S.kindsOf(S.notationSpec) });
}

/** The parser a lib/core grammar generates today, as CommonJS. */
function generatedLib(S, spec, banner) {
  const ts = S.generate(spec);
  // Types stripped, the module left as written: esbuild's own CommonJS wrapper would tie the
  // committed file to esbuild's helper text, so a dependency bump could stale it. The generator
  // exports one function, and the export is rewritten by hand.
  const js = esbuild.transformSync(ts, { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code;
  const exported = /^export function parse\(/m;
  if (!exported.test(js) || /^export /m.test(js.replace(exported, ''))) throw new Error('the generated parser exports something other than parse()');
  return `${banner}${js.replace(exported, 'function parse(')}\nmodule.exports = { parse };\n`;
}

/** The flowchart row parser the row grammar generates today. */
async function generatedRow() {
  const S = await segnoSource();
  const { makeRowGrammar } = require('../lib/core/flowchart-row-grammar.js');
  return generatedLib(S, makeRowGrammar(S).rowSpec, ROW_BANNER);
}

/** The list-text parser the list-text grammar generates today. */
async function generatedListText() {
  const S = await segnoSource();
  const { makeListTextGrammar } = require('../lib/core/list-text-grammar.js');
  return generatedLib(S, makeListTextGrammar(S).listTextSpec, LIST_BANNER);
}

/**
 * `ts`, a module of the package, as a CommonJS copy for lib/: types stripped, `import * as X from 'p'` rewritten to
 * `const X = require(requires[p])`, each top-level `export` dropped from its declaration and the names gathered into one
 * `module.exports` at the end. Nothing else changes. Like `generatedLib`, it writes the CommonJS lines itself rather than
 * take esbuild's wrapper, so a dependency bump cannot stale the copy. Any other import or export form is refused, so a
 * new one fails the build instead of reaching lib/ half-rewritten.
 */
function cjsCopy(ts, banner, requires = {}) {
  let js = esbuild.transformSync(ts, { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code;
  js = js.replace(/^import \* as (\w+) from "([^"]+)";$/gm, (_m, name, from) => {
    if (!requires[from]) throw new Error(`cjsCopy: no CommonJS path for an import of "${from}"`);
    return `const ${name} = require(${JSON.stringify(requires[from])});`;
  });
  if (/^import /m.test(js)) throw new Error('cjsCopy: an import other than `import * as X from "…"`');
  const names = [];
  js = js.replace(/^export (function|const|let|class) (\w+)/gm, (_m, kind, name) => {
    names.push(name);
    return `${kind} ${name}`;
  });
  if (/^export /m.test(js)) throw new Error('cjsCopy: an export other than `export function|const|let|class`');
  // The rewrite reads lines, so check it against esbuild's own reading of the module: a line inside a template string
  // that starts `export`, or `export const a = 1, b = 2`, would gather the wrong names, and is refused here.
  const meta = esbuild.buildSync({ stdin: { contents: ts, loader: 'ts' }, format: 'esm', metafile: true, write: false, outfile: 'copy.js', tsconfigRaw: '{}', logLevel: 'silent' }).metafile;
  const exported = Object.values(meta.outputs)[0].exports;
  if ([...names].sort().join() !== [...exported].sort().join()) throw new Error(`cjsCopy: gathered exports ${names.join(', ')} but the module exports ${exported.join(', ')}`);
  return `${banner}${js}\nmodule.exports = { ${names.join(', ')} };\n`;
}

/** The CSS parser the CSS grammar generates today: `top` for cssRefSpans, `sheet` for the tokenizer (tokens.ts). */
async function generatedCssParser() {
  const S = await segnoSource();
  return S.generate(S.makeCssGrammar(S).cssSpec, { banner: CSS_TS_BANNER });
}

/** lib/core's copy of the CSS parser: of the parser the grammar generates today, so `--check` sees a stale grammar too. */
async function generatedCss() {
  return cjsCopy(await generatedCssParser(), CSS_BANNER);
}

/**
 * The script a CLI host injects into a deck's page so Calco's in-page readers have the CSS reader: the two copies, each
 * run as the CommonJS module it is, the tokenizer's exports set as the page global `CSS_READER`
 * (lib/core/office-export-policy.js). Built from the copies' own text, so it is the same code again.
 */
async function generatedCssReaderPage() {
  const { CSS_READER } = require('../lib/core/office-export-policy.js');
  const mod = (text) => `(function (module, exports, require) {\n${text}\n})`;
  const script =
    '(() => {\n' +
    `  const parser = { exports: {} };\n  ${mod(await generatedCss())}(parser, parser.exports, null);\n` +
    "  const tokens = { exports: {} };\n" +
    `  ${mod(await generatedCssTokens())}(tokens, tokens.exports, (p) => { if (p === './css-ref.generated.js') return parser.exports; throw new Error('css reader page: no module ' + p); });\n` +
    `  globalThis[${JSON.stringify(CSS_READER)}] = tokens.exports;\n` +
    '})();\n';
  return (
    '// biome-ignore-all lint/suspicious/noTemplateCurlyInString: generated; the string is the reader\'s own code, template literals included\n' +
    '// Written by tools/build-segno-grammar.js from lib/core/css-tokens.js and lib/core/css-ref.generated.js. DO NOT EDIT —\n' +
    '// run `npm run segno-lib:build`. The script a CLI host injects into a deck\'s page so Calco\'s in-page readers read\n' +
    '// computed CSS with the one CSS reader (lib/core/office-export-policy.js `CSS_READER`).\n' +
    `module.exports = { CSS_READER_PAGE: ${JSON.stringify(script)} };\n`
  );
}

/** lib/core's copy of the CSS tokenizer. */
async function generatedCssTokens() {
  return cjsCopy(fs.readFileSync(CSS_TOKENS_SOURCE, 'utf8'), CSS_TOKENS_BANNER, { './parser.generated.js': './css-ref.generated.js' });
}

/** The HTML reference parser the package's HTML grammar generates today. */
async function generatedHtmlParser() {
  const S = await segnoSource();
  return S.generate(S.makeHtmlGrammar(S).htmlSpec, { banner: HTML_TS_BANNER });
}

/** lib/core's copy of the HTML parser: of the parser the grammar generates today, so `--check` sees a stale grammar too. */
async function generatedHtml() {
  return cjsCopy(await generatedHtmlParser(), HTML_BANNER);
}

/** lib/core's copy of the HTML reader. */
async function generatedHtmlReader() {
  return cjsCopy(fs.readFileSync(HTML_READER_SOURCE, 'utf8'), HTML_READER_BANNER);
}

/** The markers around a driver's generated region. */
const REGION_OPEN = '// ── segno:generated ── from lib/core/front-matter-grammar.js; DO NOT EDIT this region: run `npm run segno-lib:build`.';
const REGION_CLOSE = '// ── segno:generated:end ──';

/**
 * `file` with its generated region holding the parser `spec` generates today, bound to `name`. The parser's own
 * top-level names stay inside a function, and it returns `{ parse }`.
 */
async function withRegion(file, spec, name) {
  const S = await segnoSource();
  const region = `${REGION_OPEN}\n${inlineParser(S.generate(spec), name)}\n${REGION_CLOSE}`;
  const text = fs.readFileSync(file, 'utf8');
  const from = text.indexOf(REGION_OPEN);
  const to = text.indexOf(REGION_CLOSE);
  if (from < 0 || to < from) throw new Error(`${path.relative(ROOT, file)} has no generated region (${REGION_OPEN} … ${REGION_CLOSE})`);
  return text.slice(0, from) + region + text.slice(to + REGION_CLOSE.length);
}

/**
 * A generated parser `ts` as plain JavaScript bound to `name`: types stripped, its top-level names inside a function that
 * returns `{ parse }`, so they never meet the module's own.
 */
function inlineParser(ts, name) {
  const js = esbuild.transformSync(ts, { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code;
  const exported = /^export function parse\(/m;
  if (!exported.test(js) || /^export /m.test(js.replace(exported, ''))) throw new Error('the generated parser exports something other than parse()');
  // A character class over the whole input names control characters, which biome's regex rule flags.
  const body = js
    .replace(exported, 'function parse(')
    .trimEnd()
    .replace(/^(const R\d+ = \/.*[\\]u00[01].*)$/gm, '// biome-ignore lint/suspicious/noControlCharactersInRegex: a generated character class; control characters are input like any other\n$1');
  return `// biome-ignore format: generated\nconst ${name} = (() => {\n${body}\nreturn { parse };\n})();`;
}

/** front-matter-keys.mjs with the line parser the front-matter grammar generates today. */
async function generatedFrontMatter() {
  const { makeFrontMatterGrammar } = require('../lib/core/front-matter-grammar.js');
  return withRegion(FM_KEYS, makeFrontMatterGrammar(await segnoSource()).frontMatterSpec, 'lineGrammar');
}

/** The fence parser the package's front-matter grammar generates today. */
async function generatedFrontMatterFenceParser() {
  const S = await segnoSource();
  return S.generate(S.makeFrontMatterFenceGrammar(S).frontMatterFenceSpec, { banner: FM_FENCE_TS_BANNER });
}

/**
 * lib/core's copy of the fence reader: fence.ts with its types stripped and its one import, the parser, replaced by the
 * parser the grammar generates today (so `--check` sees a stale grammar too). Any other import is refused.
 */
async function generatedFrontMatterFence() {
  const js = esbuild.transformSync(fs.readFileSync(FM_FENCE_SOURCE, 'utf8'), { loader: 'ts', target: 'es2022', tsconfigRaw: '{}' }).code;
  const IMPORT = 'import * as fenceGrammar from "./fence.generated.js";\n';
  if (!js.startsWith(IMPORT) || /^import /m.test(js.slice(IMPORT.length))) throw new Error('fence.ts imports something other than its parser, first');
  return `${FM_FENCE_BANNER}\n${inlineParser(await generatedFrontMatterFenceParser(), 'fenceGrammar')}\n\n${js.slice(IMPORT.length)}`;
}

/** Does the committed file at `file` (the notation's by default) match `source`? */
const isFresh = (source, file = GENERATED) => fs.existsSync(file) && fs.readFileSync(file, 'utf8') === source;

module.exports = { generatedNotation, generatedPlain, generatedRow, generatedListText, generatedCssParser, generatedCss, generatedCssTokens, generatedCssReaderPage, generatedHtmlParser, generatedHtml, generatedHtmlReader, generatedFrontMatter, generatedFrontMatterFenceParser, generatedFrontMatterFence, isFresh, cjsCopy, GENERATED, PLAIN_GENERATED, ROW_GENERATED, LIST_GENERATED, CSS_PARSER, CSS_TOKENS_SOURCE, CSS_GENERATED, CSS_TOKENS, CSS_READER_PAGE, HTML_GENERATED, HTML_PARSER, HTML_READER_SOURCE, HTML_READER, FM_KEYS, FM_FENCE, FM_FENCE_PARSER, FM_FENCE_SOURCE };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const silent = argv.includes('--silent') || check;
  const outputs = [
    [GENERATED, generatedNotation, 'notation-grammar.ts'],
    [PLAIN_GENERATED, generatedPlain, "notation-grammar.ts's plainRecordSpec"],
    [ROW_GENERATED, generatedRow, 'lib/core/flowchart-row-grammar.js'],
    [LIST_GENERATED, generatedListText, 'lib/core/list-text-grammar.js'],
    [CSS_PARSER, generatedCssParser, 'docs/src/lib/segno-languages/css/grammar.ts'],
    [CSS_GENERATED, generatedCss, 'docs/src/lib/segno-languages/css/grammar.ts'],
    [CSS_TOKENS, generatedCssTokens, 'docs/src/lib/segno-languages/css/tokens.ts'],
    [CSS_READER_PAGE, generatedCssReaderPage, 'lib/core/css-tokens.js and its parser'],
    [HTML_PARSER, generatedHtmlParser, 'docs/src/lib/segno-languages/html/grammar.ts'],
    [HTML_GENERATED, generatedHtml, 'docs/src/lib/segno-languages/html/grammar.ts'],
    [HTML_READER, generatedHtmlReader, 'docs/src/lib/segno-languages/html/reader.ts'],
    [FM_KEYS, generatedFrontMatter, 'lib/core/front-matter-grammar.js'],
    [FM_FENCE_PARSER, generatedFrontMatterFenceParser, 'docs/src/lib/segno-languages/front-matter/grammar.ts'],
    [FM_FENCE, generatedFrontMatterFence, 'docs/src/lib/segno-languages/front-matter/fence.ts and its grammar'],
  ];
  (async () => {
    let stale = false;
    for (const [file, make, from] of outputs) {
      const source = await make();
      const rel = path.relative(ROOT, file);
      if (isFresh(source, file)) {
        if (!silent) console.log(`[build-segno-grammar] ${rel} up to date.`);
        continue;
      }
      if (check) {
        console.error(`[build-segno-grammar] STALE — ${rel} does not match ${from}; run \`npm run segno-lib:build\` and commit it.`);
        stale = true;
        continue;
      }
      fs.writeFileSync(file, source);
      if (!silent) console.log(`[build-segno-grammar] wrote ${rel}`);
    }
    if (stale) process.exit(1);
  })()
    .catch((e) => {
      console.error('[build-segno-grammar] failed:', e.message);
      process.exit(1);
    });
}
