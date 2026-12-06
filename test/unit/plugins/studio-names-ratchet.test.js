/**
 * The studioNamesPlugin ratchet (tools/check-ownership.js): the Studio and the site name no plugin in their own code
 * (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3). Each arm runs on a scratch tree
 * of two real manifests, one component folder and planted files, so the live tree is never touched.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { studioPluginVocabulary, studioPluginNameCounts, studioNamesFindings, readStudioNamesBaseline, STUDIO_NAMES_CATALOGS } = require('../../../tools/check-ownership.js');

const ROOT = path.join(__dirname, '../../..');

describe('studioNamesPlugin', () => {
  let tmp;
  const plant = (rel, text) => {
    const file = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-studio-names-'));
    for (const name of ['mermaid', 'math', 'pills']) plant(`lib/plugins/${name}/${name}.manifest.json`, fs.readFileSync(path.join(ROOT, `lib/plugins/${name}/${name}.manifest.json`), 'utf8'));
    fs.mkdirSync(path.join(tmp, 'lib/components/math/math'), { recursive: true });
  });
  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  test('the live tree sits exactly on its baseline', () => {
    assert.deepEqual(studioNamesFindings(studioPluginNameCounts(), readStudioNamesBaseline()), []);
  });

  test('the vocabulary comes from the manifests: a fence or a library brings a plugin in; a component name and a plain-word plugin stay out', () => {
    const v = studioPluginVocabulary(tmp);
    assert.ok(v.includes('mermaid'), v.join());
    assert.ok(v.includes('katex'), 'the math plugin counts through the library it vendors');
    assert.ok(!v.includes('math'), '`math` is also lib/components/math, so the bare word is ambiguous');
    assert.ok(!v.includes('pills') && !v.includes('pill'), 'a plugin with no fence and no library is outside the vocabulary');
  });

  test('every spelling counts in code; comments, authored fences, layout names, a JS global and tests do not', () => {
    plant('docs/src/components/studio/planted.tsx', [
      "const tag = 'mermaid';", // 1 mermaid
      'const css = `pre[data-lang=mermaid]`;', // 2 mermaid
      'export function ensureKatex(katexUrl: string) { return KATEX_VOCABULARY; }', // 3 katex
      "const channel = 'Mermaid parse errors';", // 3 mermaid
      '// mermaid in a line comment, katexUrl too',
      '/* mermaid in a block comment */',
      "const deck = '```mermaid\\nflowchart LR\\n```';",
      "const slide = '<!-- @meta{layout=math} -->';",
      'const r = Math.round(1.5);',
      "const url = 'https://example.com/a//b'; const after = 'mermaid';", // 4 mermaid: a `//` in a string is not a comment
    ].join('\n'));
    plant('docs/src/components/studio/planted.test.ts', "const tag = 'mermaid';\n");
    plant('lib/core/planted.js', "const sel = '.katex';\n");
    try {
      const counts = studioPluginNameCounts(tmp);
      assert.deepEqual(counts['docs/src/components/studio/planted.tsx'], { katex: 3, mermaid: 4 });
      assert.deepEqual(counts['lib/core/planted.js'], { katex: 1 });
      assert.equal(counts['docs/src/components/studio/planted.test.ts'], undefined);
    } finally {
      fs.rmSync(path.join(tmp, 'docs'), { recursive: true, force: true });
      fs.rmSync(path.join(tmp, 'lib/core'), { recursive: true, force: true });
    }
  });

  test('GENERATED markers hide names only in the regions the build writes, never in hand-written code elsewhere', () => {
    const region = (label, body) => `  // BEGIN GENERATED ${label}\n${body}\n  // END GENERATED ${label}\n`;
    // The content policy's two regions are written by the registry build from the manifests: not counted.
    plant('lib/core/content-policy.js', `const A = new Set([\n${region('PLUGIN SCRIPT NAMES', "  'mermaid-v11-min.js',")}]);\n`);
    // The same markers wrapped around hand-written code anywhere else are just comments: counted.
    plant('lib/core/sneaky.js', `const A = [\n${region('PLUGIN SCRIPT NAMES', "  'mermaid',")}];\n`);
    plant('docs/src/components/studio/sneaky.ts', `${region('ANYTHING', "const tag = 'mermaid';")}`);
    try {
      const counts = studioPluginNameCounts(tmp);
      assert.equal(counts['lib/core/content-policy.js'], undefined, 'the build-written regions are not hand-written names');
      assert.deepEqual(counts['lib/core/sneaky.js'], { mermaid: 1 });
      assert.deepEqual(counts['docs/src/components/studio/sneaky.ts'], { mermaid: 1 });
    } finally {
      fs.rmSync(path.join(tmp, 'docs'), { recursive: true, force: true });
      fs.rmSync(path.join(tmp, 'lib/core'), { recursive: true, force: true });
    }
  });

  test('a snake_case spelling counts: a name after an underscore, as well as before one', () => {
    plant('docs/src/components/studio/snake.ts', [
      'const a = render_mermaid;', // 1 mermaid: a name AFTER an underscore
      'const b = mermaid_ready;', // 2 mermaid: before one (counted already)
      'const c = has_katex_css;', // 1 katex: between two
      'const d = MERMAID_READY;', // 3 mermaid: the upper-case spelling
    ].join('\n'));
    try {
      assert.deepEqual(studioPluginNameCounts(tmp)['docs/src/components/studio/snake.ts'], { katex: 1, mermaid: 3 });
    } finally {
      fs.rmSync(path.join(tmp, 'docs'), { recursive: true, force: true });
    }
  });

  test('a catalog file is not counted', () => {
    const catalog = Object.keys(STUDIO_NAMES_CATALOGS)[0];
    plant(catalog, "export const link = 'mermaid';\n");
    try {
      assert.equal(studioPluginNameCounts(tmp)[catalog], undefined);
    } finally {
      fs.rmSync(path.join(tmp, 'docs'), { recursive: true, force: true });
    }
  });

  test('OVER the baseline fails, naming the file and the plugin; a file new to the baseline fails too', () => {
    const errors = studioNamesFindings({ 'docs/src/a.ts': { mermaid: 2 }, 'docs/src/b.ts': { katex: 1 } }, { 'docs/src/a.ts': { mermaid: 1 } });
    assert.equal(errors.length, 2, errors.join('\n'));
    assert.match(errors[0], /docs\/src\/a\.ts names the `mermaid` plugin 2 time\(s\), where the baseline allows 1/);
    assert.match(errors[1], /docs\/src\/b\.ts names the `katex` plugin 1 time\(s\), where the baseline allows 0/);
  });

  test('UNDER the baseline fails too, so the baseline moves down in the PR that earned it', () => {
    const errors = studioNamesFindings({}, { 'docs/src/a.ts': { mermaid: 1 } });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /names `mermaid` 0 time\(s\), and the baseline says 1\. Lower it/);
  });

  test('exactly on the baseline passes', () => {
    assert.deepEqual(studioNamesFindings({ 'docs/src/a.ts': { mermaid: 1 } }, { 'docs/src/a.ts': { mermaid: 1 } }), []);
  });
});
