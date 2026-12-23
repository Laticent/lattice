/**
 * The RESTORE tokens through the owned engine (`lib/engine`), the canonical render path.
 *
 * A deck value writes no token when it is the default, so one slide inside a deck that set
 * another value needs the default's own token to ask for it back: `with-spectrum`,
 * `spectrum-top`, `card-spectrum-left`, `heading-rule-auto`, `eyebrow-plain`, `headline-align-auto`.
 * Each sits in its register's override set, so the engine drops the deck's token on that axis
 * for that slide, and the slide renders as the default. markdown-it-plugins.test.js pins the
 * same contract on the plugin; this pins it where decks are actually rendered. The last test pins
 * the lint: a restore token beside a rival on its axis always loses, so the linter warns.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const latticeEngine = require(path.join(ROOT, 'lib/engine'));
const { bootRuntime } = require('../../helpers/runtime-boot');

const RESTORES = [
  ['with-spectrum', 'spectrum-solid'],
  ['spectrum-top', 'spectrum-left'],
  ['card-spectrum-left', 'card-spectrum-top'],
  ['spectrum-regular', 'spectrum-thick'],
  ['card-spectrum-regular', 'card-spectrum-hairline'],
  ['trim-spectrum-quiet', 'trim-spectrum-mono'],
  ['heading-rule-auto', 'heading-rule-accent'],
  ['eyebrow-plain', 'eyebrow-dot'],
  ['headline-align-auto', 'headline-align-center'],
];
const DECK = [
  '---', 'palette: indaco',
  'spectrum: solid left thick', 'card-spectrum: rainbow top hairline', 'trim-spectrum: mono',
  'heading-rule: accent', 'eyebrow: dot', 'headline-align: center',
  '---', '', '## Follows the deck',
  ...RESTORES.flatMap(([own]) => ['', '---', '', `<!-- @meta{class=content ${own}} -->`, '', `## ${own}`]),
].join('\n');

test('the engine drops the deck token on a restore token\'s axis, and keeps every other axis', () => {
  const doc = new JSDOM(latticeEngine.createEngine().render(DECK).html).window.document;
  const slides = [...doc.querySelectorAll('section')].filter((s) => s.querySelector('h2')).map((s) => [...s.classList]);
  assert.equal(slides.length, RESTORES.length + 1);
  const deckTokens = RESTORES.map(([, deck]) => deck);
  // THE CONTROL: the first slide carries every deck token, so each eviction below is real.
  for (const t of deckTokens) assert.ok(slides[0].includes(t), `slide 1 missing deck '${t}'; got [${slides[0].join(', ')}]`);
  RESTORES.forEach(([own, deck], i) => {
    const cls = slides[i + 1];
    assert.ok(cls.includes(own), `${own}: lost its own token; got [${cls.join(', ')}]`);
    assert.ok(!cls.includes(deck), `${own}: still carries the deck's '${deck}'; got [${cls.join(', ')}]`);
    for (const other of deckTokens.filter((t) => t !== deck)) {
      assert.ok(cls.includes(other), `${own}: dropped '${other}' from another axis; got [${cls.join(', ')}]`);
    }
  });
});

// The runtime's own mirror (lib/runtime/index.js), from a baked front-matter block: the export
// path, which reads the same override lists through its own eviction loop.
test('the runtime evicts the deck token on a restore token\'s axis too', async () => {
  const fs = require('node:fs');
  const { frontMatterBlock } = require(path.join(ROOT, 'lib/core/deck-front-matter.js'));
  const bundle = fs.readFileSync(path.join(ROOT, 'dist', 'lattice-runtime.js'), 'utf8');
  // A restore word the record table spells out (an irregular class), so it survives the compact table in
  // lib/plugins/meta.generated.mjs, where a `<key>-<value>` class such as `card-spectrum-left` is written 0.
  assert.ok(bundle.includes('with-card-spectrum'),
    'dist/lattice-runtime.js predates the restore tokens — run `npm run runtime:build` and re-run.');
  const markup = ['<section class="content"><h2>Deck</h2></section>',
    ...RESTORES.map(([own]) => `<section class="content ${own}"><h2>${own}</h2></section>`)].join('');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>${markup}${frontMatterBlock(DECK)}</body></html>`,
    { url: 'https://example.test/deck.html', runScripts: 'dangerously', pretendToBeVisual: true },
  );
  dom.window.fetch = () => Promise.reject(new Error('baked: no fetch expected'));
  await bootRuntime(dom, { bundle });
  const slides = [...dom.window.document.querySelectorAll('section')].map((s) => [...s.classList]);
  for (const [, deck] of RESTORES) assert.ok(slides[0].includes(deck), `control: slide 1 missing '${deck}'; got [${slides[0].join(', ')}]`);
  RESTORES.forEach(([own, deck], i) => {
    const cls = slides[i + 1];
    assert.ok(cls.includes(own) && !cls.includes(deck), `${own}: got [${cls.join(', ')}]`);
  });
});

test('lint: a restore token beside a rival from its axis is a conflict, since the restore always loses', () => {
  const { lintText } = require(path.join(ROOT, 'lib/authoring/lint.js'));
  const conflicts = (cls) => lintText(`---\npalette: indaco\n---\n\n<!-- @meta{class=content ${cls}} -->\n\n## A\n\nB.\n`)
    .filter((f) => f.rule === 'conflicting-variants').map((f) => f.classToken);
  for (const [restore, rival] of RESTORES) {
    assert.deepEqual(conflicts(`${restore} ${rival}`), [rival], `${restore} + ${rival}`);
    assert.deepEqual(conflicts(restore), [], `${restore} alone is clean`);
  }
  // One token per axis across the registers is clean: the axes are independent.
  assert.deepEqual(conflicts(RESTORES.map(([r]) => r).join(' ')), []);
});
