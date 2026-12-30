/**
 * THE DECLARATION CHANNEL'S DIFFERENTIAL (security spine P2; followups.d/3024): the two refusal readers that read a
 * channel `cssRefSpans` did not report, rebuilt on it, against the walks they replaced (frozen in tools/segno-legacy/).
 *
 *   - css-scan.js `findAddressStrings` (the theme, layout and package gates, through `findCssExfil`)
 *   - door-attr.mjs `cssRefTargets` (the code door)
 *
 * Compared as DECISIONS, not spellings: the old walks fold a carriage return before reading and the shared reader keeps
 * it inside a bad url token, so a value can be spelled differently while the refusal is the same. A refusal the old walk
 * made and the new one does not is allowed only where the reader says the string sits inside a `[…]` block, which CSS
 * reads whole: no declaration and no rule body opens inside it, so nothing there is fetched (the three-browser oracle in
 * the security spine note's "P2, as built" loaded every one of them, and none fetched). Everything else must hold.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '../../..');
const oldFind = require('../../../tools/segno-legacy/find-address-strings.js').findAddressStrings;
const oldDoor = require('../../../tools/segno-legacy/css-ref-targets.js').cssRefTargets;
const scan = require('../../../lib/core/css-scan.js');
const { fuzzInputs } = require('../../fixtures/web-ref-fuzz.js');
const { makeCssRefSpans } = require('../../../lib/core/css-ref-reader.js');
const declSpans = makeCssRefSpans(require('../../../lib/core/css-tokens.js').cssParser, require('../../../lib/core/css-token-readers.js'), { urlArg: true, decls: true });

const shipped = () => execFileSync('git', ['ls-files', '*.css'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && !f.startsWith('dist/')).map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);
const fuzzed = (seed) => fuzzInputs(seed, 3000, 'http://127.0.0.1:9').filter((x) => x.kind === 'css').map((x) => [x.name, x.text]);

describe('declaration channel: the rebuilt refusal readers against the walks they replaced', async () => {
  const { maskCssComments } = await import('../../../lib/core/css-comments.js');
  const door = await import('../../../lib/core/door-attr.mjs');
  const corpus = [...shipped(), ...fuzzed(7), ...fuzzed(11)];
  const refuses = (items) => items.some((a) => a.kind === 'var' || !scan.urlIsLocal(a.value));
  const drops = (targets) => targets.some((t) => !door.isPageOwnRef(t));
  // A refusal may be lost only where the reader puts THAT string inside a `[…]` block, judged per string, not per sheet.
  const bracketed = (css) => declSpans(css).filter((s) => s.selector);
  // The old walk indexes a `url(` from its name; the reader's span for the address in it may start a few characters on, at
  // the string, so a span that covers the index or starts within the same token (before its `)`) is the same string.
  const inBracketAt = (spans, index, css) => {
    const close = css.indexOf(')', index);
    const end = close < 0 ? css.length : close;
    return spans.some((s) => (s.from <= index && index < s.to) || (s.from >= index && s.from < end));
  };
  const refusing = (a) => a.kind === 'var' || !scan.urlIsLocal(a.value);

  test('every theme, layout and package gate refusal stands, but one inside a `[…]` block', () => {
    const lost = [];
    let both = 0;
    for (const [name, css] of corpus) {
      const m = maskCssComments(css);
      const was = refuses(oldFind(m));
      const is = refuses(scan.findAddressStrings(m));
      if (was && is) both++;
      if (was && !is) {
        const spans = bracketed(m);
        // every refusing item the old walk made must sit in a bracket span of the new reader
        for (const a of oldFind(m).filter(refusing)) if (!inBracketAt(spans, a.index, m)) lost.push(`${name}@${a.index}`);
      }
    }
    assert.deepEqual(lost, []);
    assert.ok(both > 2000, `the corpus is not vacuous (${both} refused by both)`);
  });

  test('every code door refusal stands, but one inside a `[…]` block', () => {
    const lost = [];
    for (const [name, css] of corpus) {
      if (!drops(oldDoor(css)) || drops(door.cssRefTargets(css))) continue;
      // every lost target must be the value of a string the new reader puts inside a `[…]` block
      const inside = new Set(bracketed(css).map((s) => s.value.trim()));
      for (const t of oldDoor(css).filter((x) => !door.isPageOwnRef(x))) if (!inside.has(t)) lost.push(`${name}:${t}`);
    }
    assert.deepEqual(lost, []);
  });

  test('no shipped stylesheet changes its verdict', () => {
    for (const [name, css] of shipped()) {
      const m = maskCssComments(css);
      assert.equal(refuses(scan.findAddressStrings(m)), refuses(oldFind(m)), name);
      assert.equal(drops(door.cssRefTargets(css)), drops(oldDoor(css)), name);
    }
  });
});

/** Hostile CSS, and for each target in it: its value, its declaration, and whether it sits in a function. */
const HOSTILE = [
  ['a"x":url(y)', [['x', '', false], ['y', 'a', false]]],
  ['p[b:c]:url(x)', [['x', '', false]]],
  ['p[b:"s";c:"t"]{d:url(x)}', [['s', '', false], ['t', '', false], ['x', 'd', false]]],
  ['b\\61 ckground:\\75rl(x)', [['x', 'background', false]]],
  ['mask/*;a:*/:/*url(no)*/url(x)', [['x', 'mask', false]]],
  ['a:url(/*b:*/x)', [['/*b:*/x', 'a', false]]],
  ['a:b;/*c:url(no)', []],
  ['a:"x\ny:url(z)', [['x', 'a', false], ['z', 'a', false]]],
  ['a:url("x\nb:url(z)', [['x', 'a', true], ['z', 'a', true]]],
  ['\fa\t:\r\n url(\f x \t)', [['x', 'a', false]]],
  ['a\u00a0b:url(x)', [['x', 'a b', false]]],
  ['@import url(x) layer(a:b);c:url(y)', [['x', '', false], ['y', 'c', false]]],
  ['@import "x";a:"y"', [['x', '', false], ['y', 'a', false]]],
  ['a:b@c d:url(x)', [['x', 'a', false]]],
  ['a@b:url(x)', [['x', '', false]]],
  ['a:image-set("x" 1x,url(y) 2x);b:"z"', [['x', 'a', true], ['y', 'a', true], ['z', 'b', false]]],
  ['a:b;c:var(--d,"x"),"y"}e:"z"', [['x', 'c', true], ['y', 'c', false], ['z', 'e', false]]],
  ['a:b(;c:"x"{d:"y"}e:"z"', [['x', 'a', true], ['y', '', true], ['z', '', true]]],
  ['a:url(x y) url(z);b:url(w)', [['x y', 'a', false], ['z', 'a', false], ['w', 'b', false]]],
  ['a\\\n:url(x)', [['x', '', false]]],
  [':"x"b"y""z"', [['x', '', false], ['y', '', false], ['z', '', false]]],
];

describe('declaration channel: what each span says', () => {
  const at = (css) => declSpans(css).map((s) => [s.value, s.decl, s.inFunction]);

  test('the declaration a string sits in, as written for a custom property', () => {
    assert.deepEqual(at('--Q:"https://x";a{background:url("//y")}'), [['https://x', '--Q', false], ['//y', 'background', false]]);
    assert.deepEqual(at('@property --p{syntax:"*";initial-value:"//z"}'), [['*', 'syntax', false], ['//z', 'initial-value', false]]);
    // an escape spells the name (`\2d` is `-`), and a comment between name and colon does not hide it
    assert.deepEqual(at('\\2d-q/**/:"u"'), [['u', '--q', false]]);
  });

  test('the first name names the declaration; `;` inside a function does not end it; a block resets it', () => {
    assert.deepEqual(at('--a: b:"x"; c: foo("y"; "w") "z"'), [['x', '--a', false], ['y', 'c', true], ['w', 'c', true], ['z', 'c', false]]);
    assert.deepEqual(at('a:hover{"k"} --x:"v"'), [['k', '', false], ['v', '--x', false]]);
    // a string in an attribute selector sits in no declaration
    assert.deepEqual(at('a[x="s"]{--Q:\'t\'}'), [['s', '', false], ['t', '--Q', false]]);
  });

  // The reader leaves a rule's text unread until a target turns up in it, so what it skipped has to come out the same (HARD RULE #22).
  test('hostile spellings: escapes, comments, unclosed strings, odd whitespace, `@import`, `image-set()`', () => {
    for (const [css, spans] of HOSTILE) assert.deepEqual(at(css), spans, JSON.stringify(css));
  });

  test('the bypass the oracle found: an address-shaped string inside `image()`, now refused', () => {
    // Chromium, WebKit and Firefox fetched it; neither old walk named it in the theme gate.
    const css = '@font-face{font-family:q;src:image("\\68\tttp\\3a\f//1\\32 7.0.0.1:9/x")} p{font-family:q}';
    assert.deepEqual(oldFind(css).filter((a) => a.kind === 'var' || !scan.urlIsLocal(a.value)), []);
    assert.deepEqual(scan.findCssExfil(css).map((f) => f.rule), ['css-url-remote']);
    // a non-address string in a function is still text
    assert.deepEqual(scan.findCssExfil('@font-face{font-family:q;src:url(data:font/woff2;base64,AA) format("woff2")}'), []);
  });
});
