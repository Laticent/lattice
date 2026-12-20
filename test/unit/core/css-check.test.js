/**
 * Unit: lib/core/css-check.js — `checkCss`, the CSS checks behind one `trust` option
 * (engineering/decisions/2026-12-02-segno-css-trust-levels.md).
 *
 * Each check is pinned ONE BY ONE at both levels: a seed it must refuse at 'untrusted', the same seed passing at
 * 'trusted' (or refused there too, for the work caps), and the check switched off by name. A level that quietly stops
 * running one check still passes a test that only counts findings.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { checkCss, CHECKS, LEVELS } = require('../../../lib/core/css-check.js');
const { NAME_RE } = require('../../../lib/core/css-scope.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const checksOf = (r) => r.findings.map((f) => f.check);

// One seed per check: the check it must trip, and the sheet. Every seed is otherwise clean for component `x`.
const SEEDS = [
  ['scope', 'section.y { color: var(--a) }'],
  ['sharedNames', '@keyframes spin { to { opacity: 1 } }'],
  ['dashedAtRules', '@property --x-a { syntax: "*"; inherits: false }'],
  ['otherAtRules', '@page { size: auto }'],
  ['import', "@import 'ardesia';"],
  ['script', 'section.x { width: expression(1) }'],
  ['badUrl', 'section.x { background: url(#a")") }'],
  ['fetch', 'section.x { background: url(//evil.example/a) }'],
  ['countBackstop', 'section.x { color: var(--a) } /* url( */'],
];

describe('checkCss — the options', () => {
  test('no options means untrusted, and untrusted needs a component', () => {
    assert.throws(() => checkCss('a{}'), /pass `component`/);
    assert.throws(() => checkCss('a{}', {}), /pass `component`/);
    assert.deepEqual(checkCss('section.x{}', { component: 'x' }), checkCss('section.x{}', { trust: 'untrusted', component: 'x' }));
  });

  test('an unknown level, an unknown check, the caps and the sink guard are refused by name', () => {
    assert.throws(() => checkCss('a{}', { trust: 'author', component: null }), /trust must be one of untrusted, trusted/);
    assert.throws(() => checkCss('a{}', { component: null, checks: { nope: false } }), /no check named "nope"/);
    assert.throws(() => checkCss('a{}', { component: null, checks: { caps: false } }), /hold at every level/);
    assert.throws(() => checkCss('a{}', { component: null, checks: { sinkGuard: false } }), /hold at every level/);
    assert.throws(() => checkCss('a{}', { component: 'Bad Name' }), /component must be/);
    for (const c of [false, true, ['x'], { toString: () => 'x' }]) assert.throws(() => checkCss('a{}', { component: c }), /component must be/, String(c));
    assert.throws(() => checkCss('a{}', { component: null, allowImports: 'lattice' }), /allowImports must be a function/);
  });

  test('the component name grammar is the manifest schema\'s', () => {
    const schema = require('../../../lib/components/manifest.schema.json');
    assert.equal(NAME_RE.source, schema.properties.name.pattern);
  });

  test('the levels: untrusted runs every check, trusted none', () => {
    assert.deepEqual(Object.keys(LEVELS), ['untrusted', 'trusted']);
    assert.ok(Object.keys(CHECKS).every((k) => LEVELS.untrusted[k] === true && LEVELS.trusted[k] === false));
    assert.deepEqual(SEEDS.map(([k]) => k).sort(), Object.keys(CHECKS).sort(), 'one seed per check');
  });
});

describe('checkCss — each check, at each level', () => {
  for (const [check, css] of SEEDS) {
    test(`${check}: refused at untrusted, passed at trusted, and switchable`, () => {
      const u = checkCss(css, { component: 'x' });
      assert.deepEqual(checksOf(u), [check], `${check} must be the one finding on ${css}`);
      assert.equal(u.ok, false);
      assert.ok(u.findings.every((f) => f.level === 'error' && typeof f.line === 'number' && f.message && f.rule));
      const t = checkCss(css, { trust: 'trusted' });
      assert.deepEqual(t.findings, [], `${check} must be off at trusted`);
      // Off by name at untrusted: no finding, and the reviewer sees it in `relaxed`.
      const off = checkCss(css, { component: 'x', checks: { [check]: false } });
      assert.deepEqual(checksOf(off), []);
      assert.deepEqual(off.relaxed, [check]);
      // On by name at trusted.
      assert.deepEqual(checksOf(checkCss(css, { trust: 'trusted', component: 'x', checks: { [check]: true } })), [check]);
    });
  }

  test("@property is allowed at trusted (the owner's answer 1)", () => {
    const css = '@property --lattice-a { syntax: "<length>"; inherits: true; initial-value: 0px }';
    assert.equal(checkCss(css, { trust: 'trusted' }).ok, true);
    assert.deepEqual(checksOf(checkCss(css, { component: 'x' })), ['dashedAtRules']);
  });

  test('a null component runs none of the four reach checks, and says so', () => {
    const css = 'section.y{} @keyframes spin{to{opacity:1}} @property --a{syntax:"*";inherits:false} @page{}';
    const r = checkCss(css, { component: null });
    assert.deepEqual(r.findings, []);
    assert.equal(r.scope, 'off');
    assert.equal(checkCss('section.x{}', { component: 'x' }).scope, 'on');
    assert.equal(checkCss('section.x{}', { component: 'x', checks: { scope: false } }).scope, 'off');
  });
});

describe('checkCss — a prepared reading', () => {
  test('a reading of another sheet is refused, not trusted', () => {
    const { checkPrepared } = require('../../../lib/core/css-check.js');
    const { prepareCss, findCssExfil, findCssImports } = require('../../../lib/core/css-scan.js');
    const evil = 'section.x { background: url(//evil.example/a) }';
    const other = prepareCss('section.x { color: red }');
    assert.throws(() => checkPrepared(evil, other, { component: 'x' }), /different sheet/);
    assert.throws(() => findCssExfil(evil, other), /different sheet/);
    assert.throws(() => findCssImports(evil, other), /different sheet/);
    assert.equal(checkPrepared(evil, prepareCss(evil), { component: 'x' }).ok, false);
  });
});

describe('checkCss — the import allowlist', () => {
  const css = "@import 'ardesia';\n@import url(//evil.example/x.css);";
  test('no allowlist refuses every import', () => {
    assert.deepEqual(checkCss(css, { component: null }).findings.map((f) => [f.check, f.line]), [['import', 1], ['import', 2], ['fetch', 2]]);
  });
  test('true allows, a string refuses with that message, anything else refuses', () => {
    const seen = [];
    const r = checkCss(css, {
      component: null,
      allowImports: (imp) => { seen.push(imp.raw); return imp.target === 'ardesia' ? true : 'not a theme'; },
    });
    assert.deepEqual(seen, ["@import 'ardesia'", '@import url(//evil.example/x.css)']);
    assert.deepEqual(r.findings.filter((f) => f.check === 'import').map((f) => f.message), ['not a theme']);
    assert.equal(checkCss(css, { component: null, allowImports: () => 1 }).findings.filter((f) => f.check === 'import').length, 2);
  });
});

describe('checkCss — the count backstop', () => {
  const count = (css) => checkCss(css, { component: null }).findings.filter((f) => f.check === 'countBackstop');
  test('every url(, @import and image-set( the tokenizer reads counts once', () => {
    for (const css of [
      'a { b: url(data:x) }',
      'a { b: url( "#f" ) }',
      'a { b: URL(#f) }',
      'a { b: u\\72l(#f) }',
      'a { b: image-set(url(#a) 1x, "#b" 2x) }',
      'a { b: -webkit-image-set(url(#a) 1x) }',
      "@import 'lattice';",
      '@IMP\\6fRT "lattice";',
      'a { b: myurl(x) }',
      'a { b: url (x) }',
      'a {} @import-x;',
      'a {} @imports;',
    ]) assert.deepEqual(count(css), [], css);
  });
  test('a url(, @import or image-set( that CSS does not read is refused', () => {
    for (const css of [
      'a{} /* url( */',
      'a{} /* @import */',
      'a{} /* image-set( */',
      'a { content: "url(" }',
      'a { content: "\\75rl(" }',
      'a { content: "@import" }',
      'a { b: url(url(x)) }',
      'a { b: url\\(x) }',
      'a { b: my-image-set(x) }',
      'a {} <!--url(#x)-->',
    ]) assert.equal(count(css).length, 1, css);
  });
  test('compared by position: one CSS reads that the text scan misses cannot pay for one hidden in a comment', () => {
    // The #3769 red team: a total-count compare balanced `<!--url(#a)` (read, not spelled) against `/* url( */`.
    const [f] = count('section.x { --k: <!--url(#a); color: red }\n/* see url( here */');
    assert.ok(f, 'the pair must not cancel');
    assert.equal(f.line, 1);
    assert.match(f.message, /CSS reads a `url\(` on this line that is not spelled as one/);
  });
  test('the finding says what to change, on the line that holds it', () => {
    const [f] = count('a {}\n\n/* url( */');
    assert.match(f.message, /this line spells `url\(` where CSS does not read one: .*Reword it so it does not spell `url\(`/);
    assert.equal(f.line, 3);
    assert.equal(count('a {}\nb { content: "\\75rl(" }')[0].line, 2, 'an escaped one, in a string');
  });
});

describe('checkCss — the work caps hold at every level', () => {
  for (const trust of ['untrusted', 'trusted']) {
    test(`${trust}: past 32 levels of ( or { is refused, and cannot be switched off`, () => {
      const opts = { trust, component: trust === 'untrusted' ? null : undefined };
      const paren = checkCss(`a { b: ${'calc('.repeat(33)}1${')'.repeat(33)} }`, opts);
      assert.deepEqual(paren.findings.map((f) => [f.check, f.rule]), [['caps', 'css-depth']]);
      assert.equal(checkCss(`a { b: ${'calc('.repeat(32)}1${')'.repeat(32)} }`, opts).ok, true);
      const brace = checkCss(`${'a{'.repeat(33)}${'}'.repeat(33)}`, opts);
      assert.deepEqual(brace.findings.map((f) => [f.check, f.rule]), [['caps', 'css-depth']]);
      assert.equal(checkCss(`${'a{'.repeat(32)}${'}'.repeat(32)}`, opts).ok, true);
    });
  }
  test('bare braces past the cap are refused with a component too (the walk sees only blocks with a head)', () => {
    const deep = `${'{'.repeat(40)}${'}'.repeat(40)}`;
    for (const css of [`section.x{${deep}}`, `@keyframes x-a{${deep}}`]) {
      assert.deepEqual(checkCss(css, { component: 'x' }).findings.map((f) => f.rule), ['css-depth'], css);
    }
  });
  test('with a component, the scope walk reports the brace cap as a cap', () => {
    const r = checkCss(`section.x{${'& a{'.repeat(33)}${'}'.repeat(34)}`, { component: 'x' });
    assert.ok(r.findings.length > 0 && r.findings.every((f) => f.check === 'caps'), JSON.stringify(checksOf(r)));
  });
});

describe('checkCss — the shipped corpus', () => {
  const files = execFileSync('git', ['ls-files', 'palettes/*.css', 'lib/*.css'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  test('every tracked sheet under palettes/ and lib/ passes at trusted', () => {
    assert.ok(files.length >= 160, `the corpus is ${files.length} sheets`);
    const refused = files.filter((f) => !checkCss(fs.readFileSync(path.join(ROOT, f), 'utf8'), { trust: 'trusted' }).ok);
    assert.deepEqual(refused, []);
  });
});
