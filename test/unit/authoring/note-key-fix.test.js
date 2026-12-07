/**
 * The quick fixes for the retired note keys and the other retired deck lines (lib/authoring/rules.md, the pre-1.0
 * migration rules): `note-key-retired`, `note-malformed`'s case slip, `pagination-unsupported-value`, the stale
 * `autosplit-retired` line and `stray-overflow-marker`. Each fix's output lints clean for its rule and renders the same
 * as the text an author writes by hand from the finding's own advice; `note-key-retired` writes exactly what
 * `lattice migrate notes` writes for that comment, and touches nothing else.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const lint = require('../../../lib/authoring/lint-core.js');
const { createEngine } = require('../../../lib/engine');

let migrate;
test.before(async () => {
  const boundaries = await import('../../../lib/core/slide-boundaries.mjs');
  const grammar = await import('../../../lib/core/note-grammar.mjs');
  const m = await import('../../../lib/authoring/notes-migrate.mjs');
  const kit = m.makeNotesKit(boundaries, require('../../../lib/authoring/notes-core.js'), grammar);
  migrate = (src) => m.migrateNotesSource(src, kit).source;
});

const engine = createEngine();
const html = (src) => engine.render(src).html;
const of = (src, rule) => lint.lintTextWith(src, {}).filter((f) => f.rule === rule);
const fixRule = (src, rule) => lint.fixAllDetailed(src, {}, false, [rule]);

describe('note-key-retired: each old comment, fixed alone, is what the migration writes', () => {
  const forms = [
    '<!-- say: The pipeline holds. -->',
    '<!-- caption: The old line. -->',
    '<!-- describe: A bar chart of revenue -->',
    '<!-- DESCRIBE: A bar chart of revenue -->',
    '<!-- reader: Read the appendix first. -->',
    '<!-- note: check the figure -->',
    '<!-- say: braces {balanced} and a } stray -->',
    '<!--\nsay: on its own lines\n-->',
  ];
  for (const form of forms) {
    test(JSON.stringify(form), () => {
      const deck = `# Slide\n\n${form}\n`;
      const [f] = of(deck, 'note-key-retired');
      assert.ok(f?.autofixable, 'the finding offers a fix');
      const fixed = lint.applyFix(deck, f, {});
      // The migration on a deck holding only this comment is the hand-migrated text.
      assert.equal(fixed, migrate(deck));
      assert.deepEqual(of(fixed, 'note-key-retired'), []);
      assert.equal(html(fixed), html(migrate(deck)));
    });
  }
});

describe('note-key-retired: the fix touches its own comment only', () => {
  const deck = [
    '---',
    'theme: lattice',
    '---',
    '',
    '# One',
    '',
    `<!-- say: ${'This is the pattern side of my taste, and it runs well past eighty characters on purpose.'} -->`,
    '',
    'Text <!-- a plain comment the author keeps --> and <!-- say: Inline line. --> more',
    '',
    '```md',
    '<!-- say: a quoted example -->',
    '```',
    '',
    '<!-- Say: capitalized, so a plain comment -->',
    '<!-- say: -->',
    '',
  ].join('\n');

  test('fix all of the rule rewrites every flagged comment and nothing else', () => {
    assert.equal(of(deck, 'note-key-retired').length, 3, 'the failing arm: three findings before');
    const res = fixRule(deck, 'note-key-retired');
    assert.deepEqual(res.skipped, []);
    assert.deepEqual(of(res.text, 'note-key-retired'), []);
    assert.match(res.text, /<!-- @say\{This is the pattern side of my taste, and it runs well past eighty characters on purpose\.\} -->/);
    assert.match(res.text, /Text <!-- a plain comment the author keeps --> and <!-- @say\{Inline line\.\} --> more/);
    assert.match(res.text, /```md\n<!-- say: a quoted example -->\n```/);
    assert.match(res.text, /<!-- Say: capitalized, so a plain comment -->/);
    // The empty one goes with its line.
    assert.doesNotMatch(res.text, /say: -->|@say\{\}/);
    assert.equal(res.text.split('\n').length, deck.split('\n').length - 1);
  });

  test('a long comment line is located (it used to be cut to 80 characters and named no line)', () => {
    const f = of(deck, 'note-key-retired').find((x) => x.line.includes('pattern side'));
    assert.ok(f.line.length > 80);
    assert.notEqual(lint.applyFix(deck, f, {}), null);
  });
});

describe('note-key-retired: the front-matter say: map', () => {
  const deck = ['---', 'theme: lattice', 'say:', '  2: "Second slide line"', '---', '', '# One', '', '```md', 'quoted', '```', '', '---', '', '# Two', ''].join('\n');

  test('moves onto its slide past a code fence, as the migration does', () => {
    const [f] = of(deck, 'note-key-retired');
    assert.equal(f.noteFix, 'say-map');
    const res = fixRule(deck, 'note-key-retired');
    // One span from the front matter to slide 2 would cross the fence, which the driver refuses (`inert`).
    assert.deepEqual(res.skipped, []);
    assert.equal(res.text, migrate(deck));
    assert.deepEqual(of(res.text, 'note-key-retired'), []);
  });

  test('a captions: map has no fix: the engine has ignored it since 2026-09-28', () => {
    const [f] = of(deck.replace('say:', 'captions:'), 'note-key-retired');
    assert.ok(f && !f.autofixable);
  });
});

describe('the other retired lines', () => {
  const cases = [
    ['pagination-unsupported-value', '---\ntheme: lattice\npagination: skip # x\n---\n\n# A\n', '---\ntheme: lattice\npagination: false # x\n---\n\n# A\n'],
    ['autosplit-retired', '---\ntheme: lattice\nautosplit: on\n---\n\n# A\n', '---\ntheme: lattice\n---\n\n# A\n'],
    ['stray-overflow-marker', '---\ntheme: lattice\noverflow-marker: dot\n---\n\n# A\n', '---\ntheme: lattice\n---\n\n# A\n'],
    ['note-malformed', '# A\n\nText <!-- @Say{Hello there} --> more\n', '# A\n\nText <!-- @say{Hello there} --> more\n'],
  ];
  for (const [rule, before, hand] of cases) {
    test(rule, () => {
      assert.equal(of(before, rule).length, 1, 'the failing arm: one finding before');
      const res = fixRule(before, rule);
      assert.equal(res.text, hand);
      assert.deepEqual(of(res.text, rule), []);
      assert.equal(html(res.text), html(hand));
    });
  }

  test('no fix where the author must choose', () => {
    // `off` at a size that splits anyway: the author picks `stress-slide` or accepts the split.
    assert.ok(!of('---\nsize: portrait\nautosplit: off\n---\n\n# A\n', 'autosplit-retired')[0].autofixable);
    // A block value under overflow-marker:.
    assert.ok(!of('---\noverflow-marker:\n  a: 1\n---\n\n# A\n', 'stray-overflow-marker')[0].autofixable);
    // An unclosed note is not a case slip.
    assert.ok(!of('# A\n\n<!-- @say{never closed -->\n', 'note-malformed')[0]?.autofixable);
  });
});
