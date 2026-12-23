// Lattice Symbols (lib/fonts/symbol-faces.js) and the glyph-coverage table it shares with the lint
// (lib/fonts/glyph-coverage.generated.js, written by tools/build-symbol-font.js).
//
// The table is held to four properties: the slices of each family are disjoint, carry no character that is emoji by
// default (those belong to Noto Color Emoji), are each inside the covered set, and cover every symbol
// the shipped decks type (measured 2026-11-29). `symbolSlicesFor` is held to the slices a text draws,
// references and escapes included, and to none for plain or accented prose. No network; the last test reads the woff2.
const test = require('node:test');
const assert = require('node:assert/strict');
const { SYMBOL_FAMILY, SYMBOL_MONO_FAMILY, SYMBOL_SLICES, symbolSlicesFor, symbolRuleCss } = require('../../../lib/fonts/symbol-faces.js');
const { COVERED_RANGES } = require('../../../lib/fonts/glyph-coverage.generated.js');
const { staleSymbolFont } = require('../../../tools/build-symbol-font.js');

const codepoints = (range) =>
  range.split(',').flatMap((r) => {
    const [a, b] = r.trim().slice(2).split('-').map((h) => Number.parseInt(h, 16));
    return Array.from({ length: (b ?? a) - a + 1 }, (_, i) => a + i);
  });
const covered = (cp) => COVERED_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);

test('the slices of each family are disjoint, emoji-free and inside the covered set', () => {
  assert.equal(SYMBOL_FAMILY, 'Lattice Symbols');
  assert.equal(SYMBOL_MONO_FAMILY, 'Lattice Symbols Mono');
  assert.deepEqual([...new Set(SYMBOL_SLICES.map((s) => s.family))].sort(), [SYMBOL_FAMILY, SYMBOL_MONO_FAMILY]);
  const seen = new Map();
  for (const { file, family, range } of SYMBOL_SLICES) {
    for (const cp of codepoints(range)) {
      const key = `${family} ${cp}`;
      assert.ok(!seen.has(key), `U+${cp.toString(16)} is in ${seen.get(key)} and ${file}`);
      seen.set(key, file);
      assert.ok(!/\p{Emoji_Presentation}/u.test(String.fromCodePoint(cp)), `U+${cp.toString(16)} in ${file} is emoji by default`);
      assert.ok(covered(cp), `U+${cp.toString(16)} in ${file} is missing from COVERED_RANGES`);
    }
  }
  assert.ok(seen.size > 1000);
});

test('every symbol the shipped decks type is covered', () => {
  // The characters examples/, exemplars/, palettes/ and the galleries typed that no text face drew (2026-11-29).
  const measured = 'Δσ′⁴⁸←↑→↓↔⇒√∞≈≠≤≥①②③④⌘⌥⌃⌫⇧✓✗▾●◎⟂⊂⋯≡⇔⇅↵';
  for (const ch of measured) assert.ok(covered(ch.codePointAt(0)), `${ch} (U+${ch.codePointAt(0).toString(16)}) is not covered`);
});

test('CJK is not covered: it stays on the system font by design', () => {
  for (const ch of '状態遷移中了한글かな') assert.ok(!covered(ch.codePointAt(0)), `${ch} should not be covered`);
});

test('Inter comes first, with the design\'s size-adjust; code gets JetBrains Mono', () => {
  const inter = SYMBOL_SLICES.find((s) => s.source === 'Inter');
  assert.equal(SYMBOL_SLICES[0], inter);
  assert.equal(inter.sizeAdjust, require('../../../lib/fonts/text-faces.js').TEXT_FACES.find((f) => f.family === 'Inter').sizeAdjust);
  assert.match(symbolRuleCss(inter, 'url(x)'), /^@font-face\{font-family:'Lattice Symbols';[^}]*size-adjust:87%;src:url\(x\);unicode-range:U\+/);
  const mono = SYMBOL_SLICES.find((s) => s.family === SYMBOL_MONO_FAMILY);
  assert.equal(mono.source, 'JetBrains Mono');
  assert.doesNotMatch(symbolRuleCss(mono, 'url(x)'), /size-adjust/);
});

test('symbolSlicesFor names the slices a text draws, and none for plain prose', () => {
  assert.deepEqual(symbolSlicesFor('Revenue → up ≥ 12%'), ['lattice-symbols-inter', 'lattice-symbols-mono']);
  assert.deepEqual(symbolSlicesFor('∈ ◎'), ['lattice-symbols-math', 'lattice-symbols-mono']);
  assert.deepEqual(symbolSlicesFor('A café in Zürich, naïve résumé — “quoted” · 12 €'), []);
  assert.deepEqual(symbolSlicesFor(''), []);
  // A numeric reference and a CSS escape count as the character they spell.
  assert.deepEqual(symbolSlicesFor('next &#x2192; and &#8805;'), ['lattice-symbols-inter', 'lattice-symbols-mono']);
  assert.deepEqual(symbolSlicesFor('h2::before{content:"\\2713"}'), ['lattice-symbols-inter']);
});

test('a base64 run never pulls in a slice', () => {
  const run = 'QUJD'.repeat(50000);
  assert.deepEqual(symbolSlicesFor(`<img src="data:image/png;base64,${run}"> plain`), []);
});

test('the lint core\'s packed copy decodes to exactly the table', () => {
  const { COVERED_PACKED } = require('../../../lib/fonts/covered-glyphs.generated.js');
  let prev = -1;
  const decoded = COVERED_PACKED.split(',').map((pair) => {
    const [gap, len] = pair.split('.').map((n) => Number.parseInt(n, 36));
    const lo = prev + 1 + gap;
    prev = lo + len;
    return [lo, prev];
  });
  assert.deepEqual(decoded, COVERED_RANGES);
});

test('the committed table matches the bundled woff2', () => {
  assert.deepEqual(staleSymbolFont(), []);
});
