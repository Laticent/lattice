/**
 * Unit: lib/plugins/global-styles.js — a plugin's document-level styles (contributes.globalStyles).
 * A rule that reaches every page is the plugin's to declare: the build drops a vendored copy only when the
 * plugin's global sheet restates it, and fails on one it does not. A global sheet may set nothing that moves or
 * repaints the page, and nothing that beats a core rule.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { documentRules, globalSheetRules, liftDeclared } = require('../../../lib/plugins/global-styles');

const ROOT = path.join(__dirname, '../../..');
const texts = (css) => documentRules(css).map((r) => r.text);

describe('document-level rules are found in every form', () => {
  test('bare, compound, descendant, in :is() and :where(), any case, and inside @media', () => {
    assert.deepEqual(texts('.a{x:1}body{counter-reset:n}html, :root {z:3}'), ['body{counter-reset:n}', 'html,:root{z:3}']);
    for (const css of ['body.foo{x:1}', 'html body{x:1}', 'html>body{x:1}', 'BODY{x:1}', ':is(:root){x:1}', ':where(html){x:1}', '@media print{body{x:1}}', '@supports (x:y){.a{b:c}:root{x:1}}', '*{x:1}', ':root *{x:1}', '*::before{x:1}']) {
      assert.equal(documentRules(css).length, 1, css);
    }
  });

  test('a brace or at-sign inside a string, or a comment, does not hide one', () => {
    assert.deepEqual(texts('.a::before{content:"}"} body{x:y}'), ['body{x:y}']);
    assert.deepEqual(texts(".a::before{content:'{'} body{x:y}"), ['body{x:y}']);
    assert.deepEqual(texts('/* body{x:y} */.a{b:c}'), []);
  });

  test('a class or attribute that only contains the word is not the document', () => {
    assert.deepEqual(texts('.accent-body{x:1}#body{x:1}[data-x="body"]{x:1}.katex .body{x:1}'), []);
    assert.deepEqual(texts('*.x{a:1}.a *{b:1}'), [], 'a qualified or scoped universal selector is not every element');
    assert.deepEqual(texts('section:where(:root[data-x] *){a:1}div:is(body){b:1}'), [], 'a typed compound is that element, whatever its :is() says');
    assert.equal(texts('.x:is(body){a:1}*:is(html,.y){b:1}html > *{c:1}').length, 3, 'an untyped compound takes the answer from its :is()');
  });
});

describe('a global sheet', () => {
  test('holds bare html, body and :root rules setting counters or the plugin\'s own properties', () => {
    assert.deepEqual(globalSheetRules('body {\n  counter-reset: katexEqnNo mmlEqnNo;\n}\n:root { --math-gap: 2px; }', 'm.global.css', 'math'), ['body{counter-reset:katexEqnNo mmlEqnNo}', ':root{--math-gap:2px}']);
  });

  test('refuses a property that can move or repaint the page, !important, and another plugin\'s property', () => {
    assert.throws(() => globalSheetRules('body{margin:0}', 'm.global.css', 'math'), /"margin" is not allowed in a global sheet/);
    assert.throws(() => globalSheetRules('html{font-size:20px}', 'm.global.css', 'math'), /"font-size" is not allowed/);
    assert.throws(() => globalSheetRules('body{background:red}', 'm.global.css', 'math'), /"background" is not allowed/);
    assert.throws(() => globalSheetRules('body{counter-reset:n !important}', 'm.global.css', 'math'), /is !important/);
    assert.throws(() => globalSheetRules(':root{--chart-x:1}', 'm.global.css', 'math'), /"--chart-x" is not allowed/);
  });

  test('refuses a selector that is not bare, an at-rule, and text that is not a rule', () => {
    assert.throws(() => globalSheetRules('body{counter-reset:n} .katex{counter-reset:n}', 'math.global.css'), /math\.global\.css: "\.katex" is not a bare document selector/);
    assert.throws(() => globalSheetRules('body.x{counter-reset:n}', 'm.global.css'), /"body\.x" is not a bare document selector/);
    assert.throws(() => globalSheetRules('@media print { body{counter-reset:n} }', 'm.global.css'), /m\.global\.css: "@media" is an at-rule/);
    assert.throws(() => globalSheetRules('body{counter-reset:n} .a{', 'm.global.css'), /is not a rule/);
    assert.throws(() => globalSheetRules('body{counter-reset:n}}', 'm.global.css'), /is not a rule/);
    assert.throws(() => globalSheetRules('body{counter-reset}', 'm.global.css'), /"counter-reset" is not a declaration/);
    assert.deepEqual(globalSheetRules('body{COUNTER-RESET: n}'), ['body{counter-reset:n}'], 'a property name compares in lower case');
  });
});

describe('a vendored sheet', () => {
  test('loses a rule the global sheet restates, in any spacing, and keeps the rest', () => {
    const declared = globalSheetRules('body {\n  counter-reset: katexEqnNo mmlEqnNo;\n}\n');
    const out = liftDeclared('.katex{a:b}body{counter-reset:katexEqnNo mmlEqnNo}.x{c:d}', declared, 'vendor.css');
    assert.equal(out, '.katex{a:b}.x{c:d}');
  });

  test('fails the build on a document-level rule the global sheet does not restate', () => {
    // A library upgrade that changes its body rule: the old restatement no longer matches.
    const declared = globalSheetRules('body { counter-reset: katexEqnNo mmlEqnNo; }');
    assert.throws(() => liftDeclared('body{counter-reset:katexEqnNo}', declared, 'vendor.css'), /vendor\.css carries a document-level rule its plugin's global sheet does not declare: body\{counter-reset:katexEqnNo\}/);
    assert.throws(() => liftDeclared('html{font-size:20px}', [], 'vendor.css'), /does not declare: html\{font-size:20px\}/);
    assert.throws(() => liftDeclared('@media print{body{counter-reset:katexEqnNo mmlEqnNo}}', declared, 'vendor.css'), /does not declare/, 'a nested copy is never the restated one');
  });

  test("the math plugin restates KaTeX's one document-level rule, and the vendored sheet holds no other", () => {
    const katex = fs.readFileSync(path.join(ROOT, 'lib/plugins/math/vendor/katex/katex.min.css'), 'utf8');
    const declared = globalSheetRules(fs.readFileSync(path.join(ROOT, 'lib/plugins/math/math.global.css'), 'utf8'), 'math.global.css', 'math');
    assert.deepEqual(declared, ['body{counter-reset:katexEqnNo mmlEqnNo}']);
    assert.deepEqual(documentRules(liftDeclared(katex, declared, 'katex.min.css')), []);
  });
});
