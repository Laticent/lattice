// `logo:` (the file and its words), the retired `logo-finish:`, and the four keys it retired (lib/core/resolve-logo.js, lint-core
// `findRetiredLogoKeys`): an unknown word warns, and an old deck migrates in one `--fix`.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { lintText, buildVocab } = require('../../../lib/authoring/lint');
const { applyAllFixes } = require('../../../lib/authoring/lint-core');

const vocab = buildVocab();
const deck = (fm) => `---\n${fm}\n---\n\n## A\n\nText.\n`;
const found = (src, rule) => lintText(src, { vocab }).filter((f) => f.rule === rule);
const fixed = (src) => applyAllFixes(src, vocab);

describe('logo: the file, then one word per axis', () => {
  test('known words lint clean, in any order, on either side of the file', () => {
    for (const v of ['feybon bottom-center', 'feybon accent-ink lg', 'title brand top-left feybon', 'sm ./brand/mark.svg', 'data:image/svg+xml,<svg viewBox="0 0 1 1"></svg> lg']) {
      assert.equal(found(deck(`logo: ${v}`), 'unknown-logo').length, 0, v);
    }
  });
  test('a second file token (usually a misspelled word), and a second word on one axis, warn', () => {
    const typo = found(deck('logo: feybon neon'), 'unknown-logo');
    assert.equal(typo.length, 1);
    assert.match(typo[0].message, /part of the file name/);
    assert.equal(found(deck('logo: feybon accent ink'), 'unknown-logo').length, 1, 'two color words');
  });
  test('a word INSIDE a file name stays in the file, and stamps no class (checker, #3637)', () => {
    const { splitLogoValue, LOGO_REGISTER } = require('../../../lib/core/resolve-logo.js');
    for (const v of ['Acme Brand Mark.svg', '"Acme Brand Mark.svg"', './my brand logo.svg']) assert.equal(splitLogoValue(v).file, v.replace(/"/g, ''), v);
    assert.deepEqual(LOGO_REGISTER.classesFromFrontMatter('logo: Acme Brand Mark.svg lg'), ['logo-lg']);
    assert.equal(found(deck('logo: Acme Brand Mark.svg lg'), 'unknown-logo').length, 0, 'a spaced file name is not a typo');
    assert.equal(splitLogoValue('./a  b.svg sm').file, './a  b.svg', 'the file keeps its own spacing');
  });
  test('a capitalized word at an end warns: it is most likely part of the file name', () => {
    const f = found(deck('logo: Brand Mark.svg'), 'unknown-logo');
    assert.equal(f.length, 1);
    assert.match(f[0].message, /reads as the `logo:` word 'brand'/);
    assert.equal(f[0].autofixable, undefined, 'no machine fix: only the author knows the file name');
  });
  test('the engine reads the file without the words', () => {
    const { splitLogoValue, LOGO_REGISTER } = require('../../../lib/core/resolve-logo.js');
    const split = splitLogoValue('top-left ./my brand.svg SM');
    assert.equal(split.file, './my brand.svg');
    assert.deepEqual(split.words, ['top-left', 'sm']);
    assert.equal(splitLogoValue('"feybon" title').file, 'feybon');
    assert.deepEqual(LOGO_REGISTER.classesFromFrontMatter('logo: feybon bottom-center lg'), ['logo-bottom-center', 'logo-lg']);
  });
});

describe('`logo-finish:` folds into `logo:` (key-renamed)', () => {
  test('alone, the key is renamed in place', () => {
    const fs = found(deck('logo-finish: top-left'), 'key-renamed');
    assert.equal(fs.length, 1);
    assert.equal(fs[0].severity, 'error');
    assert.equal(fixed(deck('logo-finish: top-left')), deck('logo: top-left'));
  });
  test('beside a `logo:` line, its words join the file, and the old line goes', () => {
    const src = deck('logo: feybon\nlogo-finish: bottom-center accent-ink lg');
    assert.equal(found(src, 'key-renamed').length, 1, 'one error at a time');
    assert.equal(fixed(src), deck('logo: feybon bottom-center accent-ink lg'));
  });
  test('a word already on `logo:` wins its axis, and its comment survives', () => {
    assert.equal(fixed(deck('logo: feybon lg # mine\nlogo-finish: bottom-center sm')), deck('logo: feybon lg bottom-center # mine'));
  });
  test('words the register does not know are dropped with the old line', () => {
    assert.equal(fixed(deck('logo: feybon\nlogo-finish: neon')), deck('logo: feybon'));
  });
  // The old register read commas, a flow list and `=` as word breaks; `logo:` reads any non-word token as the file,
  // so a raw copy of the old value would put a broken-image mark (`bottom-center,`) on every slide.
  test('a comma, a flow list or `=` in the old value migrates as words, never as a file', () => {
    assert.equal(fixed(deck('logo-finish: bottom-center, lg')), deck('logo: bottom-center lg'));
    assert.equal(fixed(deck('logo-finish: [bottom-center, lg]')), deck('logo: bottom-center lg'));
    assert.equal(fixed(deck('logo-finish: bottom=center lg # c')), deck('logo: bottom-center lg # c'));
  });
  test('the merge reads the old value the same way, so no word is lost', () => {
    assert.equal(fixed(deck('logo: feybon\nlogo-finish: bottom-center, lg')), deck('logo: feybon bottom-center lg'));
    assert.equal(fixed(deck('logo: feybon\nlogo-finish: [bottom-center, lg]')), deck('logo: feybon bottom-center lg'));
  });
  test('an old value with no word `logo:` knows is deleted, not turned into a file', () => {
    assert.doesNotMatch(fixed(deck('logo-finish: neon')), /^logo/m);
  });
});

describe('the retired keys warn and fix', () => {
  test('each retired line is reported, and exactly one finding writes the merged line', () => {
    const fs = found(deck('logo: feybon\nlogo-on: title\nlogo-x: 50\nlogo-y: 82\nlogo-scale: 1.5'), 'retired-logo-key');
    assert.deepEqual(fs.map((f) => f.line), ['logo: feybon', 'logo-on: title', 'logo-x: 50', 'logo-y: 82', 'logo-scale: 1.5']);
    assert.deepEqual(fs.filter((f) => f.replaceLine).map((f) => f.replaceLine), ['logo: feybon bottom-center lg title']);
    assert.ok(fs.every((f) => f.shapeChange), 'every one says the render changed');
    // The deletes wait for the merge, so no pass can drop a word it has not yet written.
    assert.deepEqual(fs.filter((f) => f.autofixable).map((f) => f.line), ['logo: feybon']);
  });
  test('the shipped examples\' four keys fold into one line', () => {
    const out = fixed(deck('logo: feybon\nlogo-on: title\nlogo-x: 50\nlogo-y: 82\nlogo-scale: 1.0'));
    assert.match(out, /^logo: feybon bottom-center title\n---/m);
    assert.doesNotMatch(out, /logo-on|logo-x|logo-y|logo-scale/);
    assert.equal(found(out, 'retired-logo-key').length, 0, 'nothing left to report');
  });
  test('scale picks a size word; the default scale adds none', () => {
    assert.match(fixed(deck('logo: feybon\nlogo-scale: 2')), /logo: feybon lg\n/);
    assert.match(fixed(deck('logo: feybon\nlogo-scale: 0.5')), /logo: feybon sm\n/);
    assert.match(fixed(deck('logo: feybon\nlogo-scale: 1')), /^logo: feybon\n---/m);
  });
  test('a free position snaps to the nearest berth; a lone axis is dropped', () => {
    assert.match(fixed(deck('logo: feybon\nlogo-x: 90\nlogo-y: 10')), /logo: feybon top-right\n/);
    assert.match(fixed(deck('logo: feybon\nlogo-x: 10\nlogo-y: 95')), /logo: feybon bottom-left\n/);
    const lone = fixed(deck('logo: feybon\nlogo-x: 30'));
    assert.doesNotMatch(lone, /logo-x|logo: feybon ./, 'a lone axis never positioned anything');
  });
  test('merges into the logo line without losing its words, a `logo-finish:` line too', () => {
    const out = fixed(deck('logo: feybon brand\nlogo-finish: bottom-center\nlogo-on: title\nlogo-scale: 2'));
    assert.equal((out.match(/^logo/gm) || []).length, 1, 'one line, not two');
    assert.match(out, /^logo: feybon bottom-center brand lg title\n/m);
    assert.doesNotMatch(out, /logo-on|logo-scale/);
  });
  test('with no `logo:` line, the `logo-finish:` line carries the merge: one `logo:` line, every word kept', () => {
    const out = fixed(deck('logo-finish: top-left\nlogo-style: brand\nlogo-scale: 2'));
    assert.equal((out.match(/^logo/gm) || []).length, 1, 'one line, not two');
    assert.equal(out, deck('logo: top-left tile lg'));
  });
  test('the old `logo-style:` key is renamed, its value carried over', () => {
    assert.match(fixed(deck('logo: feybon\nlogo-style: brand')), /^logo: feybon tile\n---/m);
    assert.doesNotMatch(fixed(deck('logo: feybon\nlogo-style: brand')), /logo-style/);
    assert.doesNotMatch(fixed(deck('logo: feybon\nlogo-style: auto')), /logo-style|logo: feybon ./, '`auto` is the default word');
    const both = fixed(deck('logo: feybon\nlogo-style: brand\nlogo-on: title\nlogo-x: 50\nlogo-y: 82'));
    assert.match(both, /^logo: feybon bottom-center tile title\n---/m);
    assert.equal(found(both, 'retired-logo-key').length, 0);
  });
  test('`logo-on: all` is just deleted', () => {
    const out = fixed(deck('logo: feybon\nlogo-on: all'));
    assert.doesNotMatch(out, /logo-on|logo: feybon ./);
  });

  // When the retired key is the ONLY front-matter key, deleting it used to leave `---\n---`, an empty block that every
  // front-matter reader reads on to the first slide break, so "Fix all" turned the title slide into front matter.
  test('deleting the only front-matter key keeps every slide', () => {
    const { render } = require('../../../lib/engine/index.js');
    const headings = (src) => [...String(render(src).html).matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => m[1]);
    const src = '---\nlogo-on: all\n---\n<!-- @meta{layout=title} -->\n# Q3 Board Review\n\n---\n\n# Agenda\n';
    const out = fixed(src);
    assert.equal(out, '<!-- @meta{layout=title} -->\n# Q3 Board Review\n\n---\n\n# Agenda\n');
    assert.deepEqual(headings(out), headings(src));
    assert.deepEqual(headings(out), ['Q3 Board Review', 'Agenda']);
  });
  test('the emptied block goes in a CRLF deck too', () => {
    assert.equal(fixed('---\r\nlogo-on: all\r\n---\r\n# Title\r\n'), '# Title\r\n');
  });
  test('a body that starts with its own `---` keeps that line a slide break', () => {
    const { render } = require('../../../lib/engine/index.js');
    const headings = (src) => [...String(render(src).html).matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => m[1]);
    for (const src of ['---\nlogo-on: all\n---\n---\n\n# B\n\n---\n\n# C\n', '---\r\nlogo-on: all\r\n---\r\n---\r\n# B\r\n\r\n---\r\n# C\r\n']) {
      const out = fixed(src);
      assert.doesNotMatch(out, /logo-on/);
      assert.deepEqual(headings(out), ['B', 'C'], JSON.stringify(out));
    }
  });
  test('`--- ` with a trailing space opens a slide, not front matter, so nothing is dropped', () => {
    const src = '--- \n<!-- paginate: true -->\n---\n# A\n\n---\n\n# B\n';
    assert.equal(fixed(src).startsWith('--- \n---\n'), true);
  });
  test('a deck that already began with an empty block is left as the author wrote it', () => {
    const src = '---\n---\n\n## A\n\nlogo-on: all\n';
    assert.equal(fixed(src).startsWith('---\n---\n'), true);
  });

  test('a CRLF deck keeps its line endings through the merge', () => {
    const out = fixed('---\r\nlogo: feybon\r\nlogo-scale: 2\r\n---\r\n\r\n## A\r\n');
    assert.match(out, /logo: feybon lg\r\n---/);
    assert.equal(/[^\r]\n/.test(out), false, 'no bare LF crept in');
  });
  test('the author\'s trailing comment on the logo line survives', () => {
    const out = fixed(deck('logo: feybon top-left # mine\nlogo-scale: 2'));
    assert.match(out, /logo: feybon top-left lg # mine\n/);
  });
  test('the fix says a named berth now hides chrome the old keys left showing', () => {
    const f = found(deck('logo: feybon\nlogo-x: 50\nlogo-y: 82'), 'retired-logo-key').find((x) => x.replaceLine);
    assert.match(f.fix, /hides the header, footer or page number/);
  });

  test('the old tile words are renamed on the line, the file beside them stays whole, and the comment survives', () => {
    assert.match(fixed(deck('logo: my brand.svg plate lg # mine')), /^logo: my brand\.svg tile lg # mine\n---/m);
    assert.match(fixed(deck('logo: no-plate feybon accent')), /^logo: feybon bare accent\n---/m);
  });
  test('the old tile words are renamed on a slide', () => {
    assert.match(fixed('---\nlogo: feybon\n---\n\n<!-- @meta{class=logo-plate} -->\n\n## A\n'), /class=logo-tile\b/);
    assert.match(fixed('---\nlogo: feybon\n---\n\n<!-- @meta{class=logo-no-plate} -->\n\n## A\n'), /class=logo-bare\b/);
  });
});
