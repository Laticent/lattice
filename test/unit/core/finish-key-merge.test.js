// The old `backdrop:` key folded into `finish:` (lib/finishes/finish-key-merge.js). One rule, two callers: the
// linter's `key-renamed` fix (`lattice lint --fix`) and the Studio, when a deck arrives (`foldRetiredBackdropKey`).
// The table below runs both on every case and holds them to the same deck, so the two can never drift.
// rename-vocabulary: keep — this file shows the old key on purpose, on every line.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { mergeFinishWords, foldRetiredBackdropKey } = require(path.join(ROOT, 'lib/finishes/finish-key-merge.js')); // rename-vocabulary: keep
const core = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
const { buildVocab } = require(path.join(ROOT, 'lib/authoring/lint.js'));

const vocab = buildVocab();
const deck = (...fm) => ['---', ...fm, '---', '', '# Deck', '', 'Some prose.', ''].join('\n');
/** `lattice lint --fix`, limited to the rename rule, so no other finding's fix moves the deck. */
const lintFix = (src) => core.fixAllDetailed(src, vocab, undefined, ['key-renamed']).text;

const CASES = [ // rename-vocabulary: keep (every row)
  ['name, then both axes', deck('finish: atrium', 'backdrop: 40 clear'), deck('finish: atrium 40 clear')],
  ['the old line first', deck('backdrop: 40 clear', 'finish: atrium'), deck('finish: atrium 40 clear')],
  ['an axis set on both keeps the finish word', deck('finish: atrium 60', 'backdrop: 40 clear'), deck('finish: atrium 60 clear')],
  ['both axes set on finish: the old line just goes', deck('finish: atrium 60 open', 'backdrop: 40 clear'), deck('finish: atrium 60 open')],
  ['no finish: line: the old one becomes it', deck('palette: indaco', 'backdrop: 40 clear'), deck('palette: indaco', 'finish: 40 clear')],
  ['a `%` and upper case', deck('finish: halo', 'backdrop: 60% Spot-TR'), deck('finish: halo 60 spot-tr')],
  ['a word on no axis is dropped', deck('finish: halo', 'backdrop: 40 blur'), deck('finish: halo 40')],
  ['a trailing comment stays', deck('finish: atrium  # brand', 'backdrop: 40 # quiet'), deck('finish: atrium 40 # brand')],
  ['a flow list', deck('finish: [atrium]', 'backdrop: 40 clear'), deck('finish: [atrium, 40, clear]')],
  // The last line fills one axis only, so a merge of the earlier line would show: its `clear` must not come back.
  ['two old lines: the last one wins, as the engine read it', deck('finish: atrium', 'backdrop: 20 clear', 'backdrop: 60'), deck('finish: atrium 60')],
  ['an earlier old line is deleted, not merged, either side of finish:', deck('backdrop: 40', 'finish: halo', 'backdrop: clear'), deck('finish: halo clear')],
  ['two old lines and no finish: the last becomes it', deck('palette: indaco', 'backdrop: 20 clear', 'backdrop: 60'), deck('palette: indaco', 'finish: 60')],
  ['two identical old lines', deck('finish: halo', 'backdrop: 40', 'backdrop: 40'), deck('finish: halo 40')],
  // The fix driver drops a front matter its fixes empty; the fold does the same, never leaving `---\n\n---`.
  ['the only line, with no axis word: the emptied block goes', '---\nbackdrop: blur\n---\n\n# Deck\n', '\n# Deck\n'],
];

for (const [name, before, after] of CASES) {
  test(`fold: ${name}`, () => {
    assert.equal(foldRetiredBackdropKey(before), after, 'the Studio fold');
    // Failing arm: drop the `backdrop` row from lint-core's KEY_RENAMES and the lint leaves the deck as it was.
    assert.equal(lintFix(before), after, 'lint --fix gives the same deck');
  });
}

test('an empty `finish:` decides nothing: neither caller moves a word', () => {
  const src = deck('finish:', 'backdrop: 40 clear');
  assert.equal(foldRetiredBackdropKey(src), src);
  assert.equal(lintFix(src), src);
  const f = core.lintTextWith(src, vocab).find((x) => x.rule === 'key-renamed');
  assert.ok(f, 'still reported');
  assert.notEqual(f.autofixable, true);
});

test('the old map form is reported and left alone: its words are no strength or mask', () => {
  const src = deck('finish: atrium', 'backdrop:', '  strength: 0.4');
  assert.equal(foldRetiredBackdropKey(src), src);
  assert.equal(lintFix(src), src);
  assert.ok(core.lintTextWith(src, vocab).some((x) => x.rule === 'key-renamed'));
});

test('an earlier old line in the map form stops both callers: deleting its header would orphan its children', () => {
  const src = deck('backdrop:', '  strength: 0.4', 'finish: atrium', 'backdrop: 40');
  assert.equal(foldRetiredBackdropKey(src), src);
  assert.equal(lintFix(src), src);
  const f = core.lintTextWith(src, vocab).filter((x) => x.rule === 'key-renamed');
  assert.ok(f.length && f.every((x) => x.autofixable !== true), 'reported, with no fix');
});

test('finish-override\'s nested `backdrop:` child is not the old key', () => {
  const src = deck('finish: atrium', 'finish-override:', '  backdrop:', '    strength: 0.4');
  assert.equal(foldRetiredBackdropKey(src), src);
  assert.ok(!core.lintTextWith(src, vocab).some((x) => x.rule === 'key-renamed'));
});

test('CRLF line endings are kept', () => {
  const src = '---\r\nfinish: atrium\r\nbackdrop: 40\r\n---\r\n\r\n# A\r\n';
  assert.equal(foldRetiredBackdropKey(src), '---\r\nfinish: atrium 40\r\n---\r\n\r\n# A\r\n');
});

test('mergeFinishWords fills only the empty axes', () => {
  assert.equal(mergeFinishWords('atrium', '40 clear'), 'atrium 40 clear');
  assert.equal(mergeFinishWords('atrium full', '40 clear'), 'atrium full clear');
  assert.equal(mergeFinishWords('', '40'), '40');
  assert.equal(mergeFinishWords('atrium', 'blur'), 'atrium');
});

test('under a theme that sets the new key, the rename reads only what the deck wrote', () => {
  // Failing arm: read the new key through frontMatterValue (with the theme's fallback) in lint-core's
  // findRenamedKeys, and the theme's word counts as the deck's: `rule:` is dropped instead of renamed, and
  // the theme's finish name is written into the deck.
  const all = (src) => core.fixAllDetailed(src, vocab, undefined, ['key-renamed']).text;
  assert.equal(all(deck('theme: editorial', 'rule: accent')), deck('theme: editorial', 'heading-rule: accent'));
  const folded = deck('theme: editorial', 'finish: 40');
  assert.equal(all(deck('theme: editorial', 'backdrop: 40')), folded); // rename-vocabulary: keep
  assert.equal(foldRetiredBackdropKey(deck('theme: editorial', 'backdrop: 40')), folded); // rename-vocabulary: keep
});
