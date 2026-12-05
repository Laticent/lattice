
// The `terms:` registry, read as ONE map by lib/core/resolve-narration.mjs.
// engineering/decisions/2026-11-16-terms-registry.md §3. Its older names, `acronyms:` and `lexicon:`, are retired
// (2026-11-21-plain-english-key-renames.md §1 rule 5) and never read.
const test = require('node:test');
const assert = require('node:assert/strict');

let termEntries, termsSpokenMap, glossaryEntries;
test.before(async () => {
  ({ termEntries, termsSpokenMap } = await import('../../../lib/core/resolve-narration.mjs'));
  ({ glossaryEntries } = await import('../../../lib/core/glossary-auto.mjs'));
});

const fm = (body) => `---\n${body}\n---\n\n# Deck\n`;

test('terms: a plain value is what the voice says; an empty one silences', () => {
  const md = fm('terms:\n  Derby: Darby\n  "🎯": ""\n  "Twinkima G": Twinkee mah Gee\n  "→": leads to');
  assert.deepEqual([...termsSpokenMap(md)], [['Derby', 'Darby'], ['🎯', ''], ['Twinkima G', 'Twinkee mah Gee'], ['→', 'leads to']]);
  assert.deepEqual(termEntries(md).get('Derby'), { pronounce: 'Darby' });
});

test('terms: the object form keeps meaning, pronunciation and definition apart', () => {
  const md = fm([
    'terms:',
    '  EBITDA:',
    '    expansion: earnings before interest, taxes, depreciation and amortization',
    '    pronounce: ee bit dah',
    '    definition: "A measure of operating profit."',
    '  ARR: { expansion: annual recurring revenue, definition: "Revenue that recurs." }',
    '  Glossary-only: { definition: "Has no spoken form." }',
  ].join('\n'));
  const e = termEntries(md);
  assert.deepEqual(e.get('EBITDA'), {
    expansion: 'earnings before interest, taxes, depreciation and amortization',
    pronounce: 'ee bit dah',
    definition: 'A measure of operating profit.',
  });
  // The voice says `pronounce`, else `expansion`; a definition-only entry says nothing.
  const spoken = termsSpokenMap(md);
  assert.equal(spoken.get('EBITDA'), 'ee bit dah');
  assert.equal(spoken.get('ARR'), 'annual recurring revenue');
  assert.equal(spoken.has('Glossary-only'), false);
});

test('terms: the retired acronyms: and lexicon: are not read, beside terms: or alone', () => {
  const md = fm([
    'lexicon:',
    '  Derby: Dorby',
    '  Q3: lexicon q3',
    'acronyms:',
    '  CRO: chief revenue officer',
    '  Q3: acronyms q3',
    'terms:',
    '  Derby: Darby',
  ].join('\n'));
  assert.deepEqual([...termEntries(md)], [['Derby', { pronounce: 'Darby' }]]);
  assert.equal(termsSpokenMap(md).has('Q3'), false);
  assert.equal(termsSpokenMap(md).has('CRO'), false);
});

test('terms: an under-indented field line is never read as a term of its own', () => {
  const md = fm('terms:\n  EBITDA:\n  pronounce: ee bit dah');
  assert.equal(termEntries(md).has('pronounce'), false);
});

test('glossary: a terms: definition reaches the glossary; a retired acronyms: one never does', () => {
  const md = fm('acronyms:\n  CRO: { expansion: chief revenue officer, definition: "Owns revenue." }\nterms:\n  ARR: { expansion: annual recurring revenue, definition: "Revenue that recurs." }');
  assert.deepEqual(glossaryEntries(md), [{ term: 'ARR', definition: 'Revenue that recurs.' }]);
});
