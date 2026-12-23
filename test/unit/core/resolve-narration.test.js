const test = require('node:test');
const assert = require('node:assert/strict');

// ESM module under test — dynamic import from this CJS test.
let termEntries, termsSpokenMap, frontMatterLang, narration;
test.before(async () => {
  narration = await import('../../../lib/core/resolve-narration.mjs');
  ({ termEntries, termsSpokenMap, frontMatterLang } = narration);
});

const fm = (body) => `---\n${body}\n---\n\n# Deck\n`;

test('terms: a quoted glyph or a WORD → what the voice says', () => {
  const spoken = termsSpokenMap(fm('terms:\n  "→": leads to\n  Kubernetes: koober-net-eez'));
  assert.equal(spoken.get('→'), 'leads to');
  assert.equal(spoken.get('Kubernetes'), 'koober-net-eez'); // a word key, not just a glyph
});

test('terms: an empty value is kept as the deliberate "silence this token" signal', () => {
  const spoken = termsSpokenMap(fm('terms:\n  "🎯": ""'));
  assert.equal(spoken.get('🎯'), '');
});

test('terms: a double-quoted value decodes escaped quotes/backslashes (writer↔reader symmetry)', () => {
  // front-matter.ts `quoteIfNeeded` writes `"say \"hi\""` for a value with a quote; the reader decodes it.
  const spoken = termsSpokenMap(fm('terms:\n  "x": "say \\"hi\\""\n  "y": "a\\\\b"'));
  assert.equal(spoken.get('x'), 'say "hi"');
  assert.equal(spoken.get('y'), 'a\\b');
});

test('terms: the flow and block object forms carry expansion and a comma-safe definition', () => {
  const e = termEntries(fm('terms:\n  ARR: { expansion: annual recurring revenue, definition: "Revenue, recurring yearly." }\n  EBITDA:\n    expansion: ee bit dah\n    definition: Earnings before interest, taxes, and amortization.'));
  assert.deepEqual(e.get('ARR'), { expansion: 'annual recurring revenue', definition: 'Revenue, recurring yearly.' });
  assert.equal(e.get('EBITDA').expansion, 'ee bit dah');
  assert.match(e.get('EBITDA').definition, /^Earnings before interest, taxes, and amortization\.$/);
});

test('terms: last duplicate wins; a dedented sibling key ends the block', () => {
  const spoken = termsSpokenMap(fm('palette: indaco\nterms:\n  X: first\n  X: second\ncolor-mode: dark'));
  assert.equal(spoken.get('X'), 'second');
  assert.equal(spoken.size, 1);
});

test('blockLines is indent-aware: a nested terms: is NOT a block of its own', () => {
  // Only a ROOT `terms:` (column 0) is a real block. Red-team follow-up, PR #952.
  assert.equal(termEntries(fm('lenses:\n  board:\n  terms:\n    CRO: chief revenue officer')).size, 0);
});

test('tolerates trailing whitespace after the opening/closing fence (parity with app parsers)', () => {
  const e = termEntries('--- \nterms:\n  CRO: { expansion: chief revenue officer }\n--- \n\n# Deck\n');
  assert.equal(e.get('CRO').expansion, 'chief revenue officer'); // NOT silently dropped
});

test('absent key → empty map; non-string input is safe (never throws)', () => {
  assert.equal(termEntries(fm('palette: indaco')).size, 0);
  assert.equal(termEntries('# no front matter\n').size, 0);
  for (const v of [null, undefined, 42, {}]) {
    assert.equal(termEntries(v).size, 0);
  }
});

// ── the retired keys (2026-11-21-plain-english-key-renames.md §1 rule 5) ───────────────────────

test('the retired acronyms: and lexicon: are NOT read: terms: is the one registry', () => {
  const md = fm('acronyms:\n  CRO: chief revenue officer\nlexicon:\n  "→": leads to\n  Derby: Darby');
  assert.equal(termEntries(md).size, 0, 'neither old block reaches the registry');
  assert.equal(termsSpokenMap(md).size, 0);
  // The old accessors are gone, not left returning an empty map.
  for (const name of ['parseNarrationFrontMatter', 'lexiconMap', 'acronymSpokenMap', 'acronymEntries']) {
    assert.equal(Object.hasOwn(narration, name), false, name);
    assert.equal(Object.hasOwn(narration.default, name), false, name);
  }
});

// ── the retired say: map (engineering/decisions/2026-11-20-four-notes.md N6) ─────────────────

test('the front-matter say: map is NOT read: a slide\'s say line lives on the slide as @say{…}', () => {
  assert.equal(termEntries(fm('say:\n  3: FY26 revenue grew forty percent.\n  5: Net dollar retention held.')).size, 0);
  assert.equal(Object.hasOwn(narration, 'frontMatterSayMap'), false, 'the accessor is gone, not left returning an empty map');
  assert.equal(Object.hasOwn(narration.default, 'frontMatterSayMap'), false);
});

// The locale-guard signal (#919): the Marp `lang:` directive marks a deck's narration
// language. Both narration producers read it via this one helper so they can't drift.
test('frontMatterLang reads the Marp lang: directive, lowercased; absent → null', () => {
  assert.equal(frontMatterLang(fm('lang: fr')), 'fr');
  assert.equal(frontMatterLang(fm('lang: en-US')), 'en-us'); // lowercased for the isEnglishLang test
  assert.equal(frontMatterLang(fm('palette: indaco\nlang: "de"')), 'de'); // quoted, among other keys
  assert.equal(frontMatterLang(fm('palette: indaco')), null); // absent → null (English default)
});

test('frontMatterLang: bad input and a language: look-alike key never mis-fire', () => {
  for (const v of [null, undefined, 42, {}]) assert.equal(frontMatterLang(v), null);
  // `language:` must NOT match the `lang:` key (the `:` follows `lang` exactly).
  assert.equal(frontMatterLang(fm('language: klingon')), null);
});
