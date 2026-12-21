/**
 * Lente's `partTexts` (lib/core/lente-host.mjs) equals the engine's own section split on every committed deck.
 *
 * `partTexts` replaced lib/core/section-source-split.js as the CLI's chart-narration split (lattice.js) on 2026-12-21
 * (engineering/decisions/2026-12-21-lente-code-complete-plan.md §2, PR 2). The old function stays as a test oracle,
 * test/helpers/engine-section-sources.js: the engine's `bakeSplits` plus the deck model's boundaries, written without
 * Lente. Equal on the corpus means the swap changes no narration a committed deck exports.
 *
 * KNOWN, three shapes where the two differ; no committed deck hits one:
 * - a BOM right after the front matter: the engine renders `\uFEFF---` as text; the oracle keeps that line in the
 *   slide, Lente drops it (followups.d/4433-p3-lente-bom-after-front-matter.md). Same count, so narration stays aligned, but a chart on that slide would narrate from the other text;
 * - a hidden slide split on its headings: the oracle's parts carry the `<!-- _hide: true -->` that `bakeSplits` writes;
 *   the CLI drops hidden sections before it narrates;
 * - an empty deck: the oracle gives one empty section, Lente none; neither narrates a chart.
 * The test fails when a KNOWN shape starts agreeing, so its entry goes.
 *
 * Integration tier: it reads every committed deck (about 3 s). No clock, no network (HARD RULE #32).
 */

const { test, describe, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const { splitSourceToSections } = require(path.join(ROOT, 'test/helpers/engine-section-sources.js'));

let partTexts;
let appendAutoGlossary;
before(async () => {
  ({ partTexts } = await import(path.join(ROOT, 'lib/core/lente-host.mjs')));
  ({ appendAutoGlossary } = await import(path.join(ROOT, 'lib/core/glossary-auto.mjs')));
});

const decks = () =>
  execFileSync('git', ['ls-files', '--', '*.md'], { cwd: ROOT, encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((rel) => path.join(ROOT, rel))
    .filter((p) => fs.existsSync(p))
    .map((p) => [path.relative(ROOT, p), fs.readFileSync(p, 'utf8')])
    .filter(([, text]) => /^\uFEFF?---\r?\n/.test(text));

const SHAPES = {
  'CRLF line endings': '---\r\ntheme: x\r\n---\r\n\r\n# A\r\n\r\n---\r\n\r\n# B\r\n',
  'a leading BOM': '\uFEFF---\ntheme: x\n---\n\n# A\n\n---\n\n# B\n',
  'an empty middle slide': '---\nx: 1\n---\n\n# A\n\n---\n\n---\n\n# C\n',
  'a leading break': '---\nx: 1\n---\n\n---\n\n# A\n',
  'a trailing break': '---\nx: 1\n---\n\n# A\n\n---\n',
  'a fenced --- and a *** break': '---\nx: 1\n---\n\n# A\n\n```\n---\n```\n\n***\n\n# B\n',
  'no front matter': '# A\n\n---\n\n# B\n',
  'split: headings': '---\nsplit: headings\n---\n\n## A\n\nx\n\n## B\n\ny\n\n---\n\n# C\n',
  'a leading link definition': '---\nx: 1\n---\n\n[a]: /u\n\n---\n\n# A [a]\n',
  'a setext heading': '---\nx: 1\n---\n\nTitle\n---\n\nbody\n',
};

const KNOWN = {
  'a BOM after the front matter': ['---\ntheme: indaco\n---\n\uFEFF---\n\n# Two\n', ['---\n\n# Two'], ['# Two']],
  'a hidden slide split on its headings': [
    '---\nx: 1\n---\n\n<!-- @meta{hide} -->\n\n## A\n\n## B\n\n---\n\n# C\n',
    ['<!-- @meta{hide} -->\n\n## A\n\n\n<!-- _hide: true -->', '## B\n\n\n<!-- _hide: true -->', '# C'],
    ['<!-- @meta{hide} -->\n\n## A', '## B', '# C'],
  ],
  'an empty deck': ['', [''], []],
};

describe("Lente's partTexts and the engine's section split", () => {
  test('agree on every committed deck', () => {
    const all = decks();
    assert.ok(all.length > 1000, `only ${all.length} decks found`);
    const differ = all.filter(([, text]) => JSON.stringify(partTexts(text)) !== JSON.stringify(splitSourceToSections(text))).map(([rel]) => rel);
    assert.deepEqual(differ, []);
  });

  // What the CLI splits is `appendAutoGlossary(md)` (lattice.js): a deck with `glossary: auto` gains its glossary slide
  // first. The same equality on that input, so the swap holds on what the export actually reads.
  test('agree on every committed deck as the CLI feeds it, auto glossary appended', () => {
    const all = decks();
    const grew = all.filter(([, text]) => appendAutoGlossary(text) !== text).length;
    assert.ok(grew > 0, 'no committed deck gains an auto glossary: this arm proves nothing');
    const differ = all
      .filter(([, text]) => {
        const fed = appendAutoGlossary(text);
        return JSON.stringify(partTexts(fed)) !== JSON.stringify(splitSourceToSections(fed));
      })
      .map(([rel]) => rel);
    assert.deepEqual(differ, []);
  });

  for (const [name, text] of Object.entries(SHAPES)) {
    test(`agree on ${name}`, () => {
      assert.deepEqual(partTexts(text), splitSourceToSections(text));
    });
  }

  for (const [name, [text, oracle, lente]] of Object.entries(KNOWN)) {
    test(`KNOWN: differ on ${name}`, () => {
      assert.deepEqual(splitSourceToSections(text), oracle);
      assert.deepEqual(partTexts(text), lente, `partTexts changed on ${name}: if it now agrees, delete the KNOWN entry`);
    });
  }

  // The failing arm (HARD RULE #34): a cut that loses the heading split differs from the oracle on the corpus.
  test('failing arm: written slides without their heading parts differ from the engine', async () => {
    const { openDeck } = await import(path.join(ROOT, 'lib/core/lente-host.mjs'));
    const written = (text) => {
      const doc = openDeck(text);
      return doc.units.map((_, i) => doc.unitText(i).trim());
    };
    assert.notDeepEqual(written(SHAPES['split: headings']), splitSourceToSections(SHAPES['split: headings']));
  });
});
