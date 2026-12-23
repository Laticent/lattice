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
    'palette: lattice',
    '---',
    '',
    '# One',
    '',
    // A named note: this is a deck written after the four notes, so its plain comments are its author's own. (With no
    // named note and two plain comments it reads as 1.x, and the whole migration is the fix: the case below.)
    '<!-- @alt{A chart of revenue} -->',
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
  const deck = ['---', 'palette: lattice', 'say:', '  2: "Second slide line"', '---', '', '# One', '', '```md', 'quoted', '```', '', '---', '', '# Two', ''].join('\n');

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

// The checker's cases on PR 3928: each wrote the wrong text, or offered a fix that did nothing.
describe('note fixes: the checker cases', () => {
  test('a say: map and an old say: comment on one slide: the slide line wins, as the migration writes', () => {
    const deck = '---\npalette: lattice\nsay:\n  1: From the map\n---\n\n# A\n\n<!-- say: From the slide -->\n';
    const res = lint.fixAllDetailed(deck, {});
    assert.equal(res.text, migrate(deck));
    assert.doesNotMatch(res.text, /From the map/);
  });

  test('a 1.x deck (plain comments as notes, no named note): an old say: comment fixes by the whole migration', () => {
    // A fix of the one comment would give the deck a named note, and `plain-comment-notes` would stop offering to
    // migrate the plain ones (editor-lint.spec.ts, "Fix all migrates a deck whose speaker notes are plain comments").
    const deck = '# Title\n\n<!-- Open on the drop. -->\n\n---\n\n## Two\n\n<!-- Pause. -->\n\n<!-- say: The pipeline holds. -->\n';
    const [f] = of(deck, 'note-key-retired');
    assert.equal(f.rewrite, 'migrate-notes');
    assert.equal(lint.applyFix(deck, f, {}), migrate(deck));
    assert.equal(lint.fixAllDetailed(deck, {}).text, migrate(deck));
  });

  test('two old comments on one line: each fix rewrites its own comment', () => {
    const deck = '# A\n\n<!-- say: one --> <!-- say: two -->\n';
    const [a, b] = of(deck, 'note-key-retired');
    assert.equal(lint.applyFix(deck, a, {}), '# A\n\n<!-- @say{one} --> <!-- say: two -->\n');
    assert.equal(lint.applyFix(deck, b, {}), '# A\n\n<!-- say: one --> <!-- @say{two} -->\n');
    const res = fixRule(deck, 'note-key-retired');
    assert.deepEqual(res.skipped, []);
    assert.equal(res.text, '# A\n\n<!-- @say{one} --> <!-- @say{two} -->\n');
  });

  test('a CRLF say: map is offered no fix, since the migration changes nothing there', () => {
    const [f] = of('---\r\npalette: lattice\r\nsay:\r\n  1: Hi\r\n---\r\n\r\n# A\r\n', 'note-key-retired');
    assert.ok(f && !f.autofixable);
  });

  test('a BOM say: map moves, and the deck keeps its BOM', () => {
    const deck = '\uFEFF---\npalette: lattice\nsay:\n  1: Hi\n---\n\n# A\n';
    const [f] = of(deck, 'note-key-retired');
    assert.equal(lint.applyFix(deck, f, {}), '\uFEFF---\npalette: lattice\n---\n\n# A\n\n<!-- @say{Hi} -->\n');
  });

  test('an emptied note inside a line takes one space with it', () => {
    assert.equal(fixRule('# A\n\nText <!-- say: --> more\n', 'note-key-retired').text, '# A\n\nText more\n');
  });

  test('the @Say{ case fix rewrites the flagged comment, never prose or inline code', () => {
    const code = '# A\n\n`<!-- @Say{x} -->` <!-- @Say{x} -->\n';
    assert.equal(fixRule(code, 'note-malformed').text, '# A\n\n`<!-- @Say{x} -->` <!-- @say{x} -->\n');
    const prose = '# A\n\nType @Say{x} wrong, as here: <!-- @Say{y} -->\n';
    assert.equal(fixRule(prose, 'note-malformed').text, '# A\n\nType @Say{x} wrong, as here: <!-- @say{y} -->\n');
  });

  test('pagination: skip inside a style: block has no fix (it would pull the line out of the block)', () => {
    const deck = '---\npagination: true\nstyle: |\n  pagination: skip\n---\n# A\n---\n# B\n';
    for (const f of of(deck, 'pagination-unsupported-value')) assert.ok(!f.autofixable);
    assert.equal(lint.fixAllDetailed(deck, {}).text, deck);
  });
});

describe('the other retired lines', () => {
  const cases = [
    ['pagination-unsupported-value', '---\npalette: lattice\npagination: skip # x\n---\n\n# A\n', '---\npalette: lattice\npagination: false # x\n---\n\n# A\n'],
    ['autosplit-retired', '---\npalette: lattice\nautosplit: on\n---\n\n# A\n', '---\npalette: lattice\n---\n\n# A\n'],
    ['stray-overflow-marker', '---\npalette: lattice\noverflow-marker: dot\n---\n\n# A\n', '---\npalette: lattice\n---\n\n# A\n'],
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
