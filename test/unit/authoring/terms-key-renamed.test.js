// `terms-key-renamed`: `acronyms:` and `lexicon:` were older names for `terms:`
// (engineering/decisions/2026-11-16-terms-registry.md), retired with no alias
// (engineering/decisions/2026-11-21-plain-english-key-renames.md §1 rule 5). The engine reads neither, so each
// is an error that names `terms:`, and the fix moves the entries so every term sounds the same and keeps what it
// stands for.
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core');

const vocab = { names: new Set(), modifiers: new Set(), capacity: {} };
const findings = (src) => core.lintTextWith(src, vocab).filter((f) => f.rule === 'terms-key-renamed');
const fix = (src) => core.fixAllDetailed(src, vocab).text;
let termEntries, termsSpokenMap;
test.before(async () => {
  ({ termEntries, termsSpokenMap } = await import('../../../lib/core/resolve-narration.mjs'));
});

describe('terms-key-renamed', () => {
  test('a terms: block, or no block, is silent', () => {
    assert.deepEqual(findings('---\nterms:\n  Derby: Darby\n---\n\n# Deck\n'), []);
    assert.deepEqual(findings('---\npalette: indaco\n---\n\n# Deck\n'), []);
  });

  test('each old key is an ERROR that names terms:, and the engine reads neither', () => {
    const src = '---\nlexicon:\n  Derby: Darby\nacronyms:\n  CRO: chief revenue officer\n---\n\n# Deck\n';
    const f = findings(src);
    assert.deepEqual(f.map((x) => [x.classToken, x.severity, x.autofixable]), [['lexicon', 'error', true], ['acronyms', 'error', true]]);
    for (const x of f) {
      assert.match(x.message, /is now `terms:`; the deck ignores the old key/);
      assert.deepEqual(x.replacement, { from: x.classToken, to: 'terms' });
    }
    // The failing arm: before the fix the deck says nothing it asked for.
    assert.equal(termsSpokenMap(src).size, 0);
  });

  test('lexicon: moves as written', () => {
    const src = '---\nlexicon:\n  Derby: Darby\n  "→": leads to\n  "🎯":\n---\n\n# Deck\n';
    const fixed = fix(src);
    assert.equal(fixed, '---\nterms:\n  Derby: Darby\n  "→": leads to\n  "🎯": ""\n---\n\n# Deck\n');
    assert.deepEqual(findings(fixed), []);
    assert.deepEqual([...termsSpokenMap(fixed)], [['Derby', 'Darby'], ['→', 'leads to'], ['🎯', '']]);
  });

  test('acronyms: keeps each plain value as the expansion, quoting one the flow form would split', () => {
    const src = [
      '---',
      'palette: indaco # kept',
      'acronyms:',
      '  CRO: chief revenue officer',
      '  EMEA: Europe, the Middle East and Africa',
      '  ARR: { expansion: annual recurring revenue, definition: "Revenue that recurs." }',
      '  EBITDA:',
      '    expansion: ee bit dah',
      '    definition: "Operating profit."',
      '---',
      '',
      '# Deck',
      '',
    ].join('\n');
    const fixed = fix(src);
    assert.equal(fixed, [
      '---',
      'palette: indaco # kept',
      'terms:',
      '  CRO: { expansion: chief revenue officer }',
      '  EMEA: { expansion: "Europe, the Middle East and Africa" }',
      '  ARR: { expansion: annual recurring revenue, definition: "Revenue that recurs." }',
      '  EBITDA:',
      '    expansion: ee bit dah',
      '    definition: "Operating profit."',
      '---',
      '',
      '# Deck',
      '',
    ].join('\n'));
    assert.deepEqual(findings(fixed), []);
    // The voice says what the old key said, and every entry still knows what it stands for.
    assert.deepEqual([...termsSpokenMap(fixed)], [
      ['CRO', 'chief revenue officer'],
      ['EMEA', 'Europe, the Middle East and Africa'],
      ['ARR', 'annual recurring revenue'],
      ['EBITDA', 'ee bit dah'],
    ]);
    assert.equal(termEntries(fixed).get('EMEA').expansion, 'Europe, the Middle East and Africa');
    assert.equal(termEntries(fixed).get('EBITDA').definition, 'Operating profit.');
  });

  test('both blocks become one terms: block; an acronym still replaces a lexicon entry of the same term', () => {
    const src = '---\nacronyms:\n  CRO: chief revenue officer\nlexicon:\n  CRO: crow\n  Derby: Darby\npalette: x\n---\n\n# Deck\n';
    const fixed = fix(src);
    assert.equal(fixed, '---\nterms:\n  Derby: Darby\n  CRO: { expansion: chief revenue officer }\npalette: x\n---\n\n# Deck\n');
    assert.deepEqual(findings(fixed), []);
    // The old reader layered acronyms over lexicon, so CRO said its expansion.
    assert.deepEqual([...termsSpokenMap(fixed)], [['Derby', 'Darby'], ['CRO', 'chief revenue officer']]);
  });

  test('the entries join an existing terms: block, at its indent', () => {
    const src = '---\nterms:\n    Yearn: yurn\npalette: x\nacronyms:\n  CRO: chief revenue officer\n---\n\n# Deck\n';
    const fixed = fix(src);
    assert.equal(fixed, '---\nterms:\n    Yearn: yurn\n    CRO: { expansion: chief revenue officer }\npalette: x\n---\n\n# Deck\n');
    assert.deepEqual([...termsSpokenMap(fixed)], [['Yearn', 'yurn'], ['CRO', 'chief revenue officer']]);
  });

  test('a term terms: already sets blocks the fix (there the old reader merged field by field)', () => {
    const src = '---\nterms:\n  CRO: { definition: Owns revenue. }\nacronyms:\n  CRO: chief revenue officer\n---\n\n# Deck\n';
    assert.deepEqual(findings(src).map((x) => [x.severity, x.autofixable]), [['error', false]]);
    assert.equal(fix(src), src);
  });

  test('an acronyms: entry its own parser skipped blocks the fix (moving would start speaking it)', () => {
    for (const src of [
      '---\nacronyms:\n  "R&D": research and development\n  CRO: chief revenue officer\n---\n\n# Deck\n',
      '---\nacronyms:\n  FOO: { definition: only a definition }\n---\n\n# Deck\n',
      '---\nacronyms:\n  FOO:\n    definition: only a definition\n---\n\n# Deck\n',
    ]) {
      assert.deepEqual(findings(src).map((x) => [x.classToken, x.autofixable]), [['acronyms', false]], src);
      assert.equal(fix(src), src);
    }
  });

  test('an inline terms: line, or an old key written inline or twice, blocks the fix', () => {
    for (const src of [
      '---\nlexicon:\n  Derby: Darby\nterms: {}\n---\n\n# Deck\n',
      '---\nacronyms: { CRO: chief revenue officer }\n---\n\n# Deck\n',
      '---\nlexicon:\n  Derby: Dorby\nlexicon:\n  Derby: Darby\n---\n\n# Deck\n',
    ]) {
      assert.ok(findings(src).length, src);
      assert.ok(findings(src).every((x) => x.severity === 'error' && !x.autofixable), src);
      assert.equal(fix(src), src);
    }
  });

  test('the linter\'s pre-1.0 rows point at this rule, and the 1.0 settings table has neither name', () => {
    const { DECK_SETTINGS } = require('../../../lib/core/deck-settings');
    const { RETIRED_DECK_KEYS } = require('../../../lib/authoring/retired-deck-keys');
    for (const key of ['lexicon', 'acronyms']) {
      const row = RETIRED_DECK_KEYS.find((r) => r.key === key);
      assert.equal(row.replacement, 'terms', key);
      assert.equal(row.rule, 'terms-key-renamed', key);
      assert.equal(DECK_SETTINGS.find((r) => r.key === key), undefined, key);
    }
  });
});
