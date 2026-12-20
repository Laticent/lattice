/**
 * The `card-tag:` register — the look of every card tag (lib/core/resolve-card-tag.js).
 *
 *   1. the kernel sorts words onto the color, size, placement and alignment axes and drops what
 *      it does not know;
 *   2. BOTH render paths stamp the tokens (the engine here, the real runtime bundle below)
 *      and a slide's word evicts the deck's on its own axis only;
 *   3. the linter warns on an unknown word and a doubled axis, and the per-slide classes are a
 *      closed vocabulary;
 *   4. the CSS sets the register's pair on the TAG ITSELF, so it beats a component's native
 *      pair (decision's categorical cycle, set on its cards) without a selector contest.
 *
 * engineering/decisions/2026-09-27-card-tag-register.md §3.3, §6 phases 2 and 3.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..', '..', '..');
const latticeEngine = require(path.join(ROOT, 'lib/engine'));
const {
  CARD_TAG_TOKENS, parseCardTag, cardTagClasses, readCardTag,
  isCardTagColorToken, isCardTagSizeToken, isCardTagPlacementToken, isCardTagAlignToken, cardTagTokenAxis,
} = require(path.join(ROOT, 'lib/core/resolve-card-tag.js'));
const { lintText } = require(path.join(ROOT, 'lib/authoring/lint.js'));

const DECISION = '<!-- @meta{layout=decision} -->\n\n## One\n\n- Build\n  - Owns it.\n- Buy\n  - Rents it.';
const deck = (fm, body) =>
  ['---', 'palette: indaco', ...fm, '---', '', body || `${DECISION}\n\n---\n\n## Two\n\nMore prose.`].join('\n');
const classesOf = (fm, body) => {
  const doc = new JSDOM(latticeEngine.createEngine().render(deck(fm, body)).html).window.document;
  return [...doc.querySelectorAll('section')].map((s) => s.className.split(/\s+/).filter(Boolean));
};

test('kernel: words sort onto four axes; order and case do not matter', () => {
  assert.deepEqual(cardTagClasses('neutral large'), ['card-tag-neutral', 'card-tag-large']);
  assert.deepEqual(cardTagClasses('center band neutral'), ['card-tag-neutral', 'card-tag-band', 'card-tag-center']);
  assert.deepEqual(cardTagClasses('Foot, END small bare'), ['card-tag-bare', 'card-tag-small', 'card-tag-foot', 'card-tag-end']);
  assert.deepEqual(cardTagClasses('notch'), ['card-tag-notch']);
  assert.deepEqual(cardTagClasses('inline start'), ['card-tag-inline', 'card-tag-start']);
  assert.deepEqual(cardTagClasses('Large, NEUTRAL'), ['card-tag-neutral', 'card-tag-large']);
  assert.deepEqual(cardTagClasses('small'), ['card-tag-small']);
  assert.deepEqual(cardTagClasses('bare'), ['card-tag-bare']);
});

test('kernel: unknown words stamp nothing; a second word on a filled axis is dropped', () => {
  const p = parseCardTag('neutral bare band foot huge');
  assert.equal(p.color, 'neutral');
  assert.equal(p.placement, 'band');
  assert.deepEqual(p.duplicate, ['bare', 'foot']);
  assert.deepEqual(p.unknown, ['huge']);
  assert.deepEqual(cardTagClasses('side'), [], 'no side placement (owner decision Q5)');
  assert.deepEqual(cardTagClasses(''), []);
  assert.equal(readCardTag('palette: indaco'), null);
});

test('kernel: every token sits on exactly one axis', () => {
  for (const t of CARD_TAG_TOKENS) {
    const hits = [isCardTagColorToken, isCardTagSizeToken, isCardTagPlacementToken, isCardTagAlignToken].filter((f) => f(t));
    assert.equal(hits.length, 1, t);
    assert.notEqual(cardTagTokenAxis(t), '', t);
  }
  assert.equal(CARD_TAG_TOKENS.length, 15);
  assert.equal(isCardTagColorToken('tag-bordered'), false, 'the inline-pill shape word is not a register token');
});

test('engine: stamps the tokens on every slide, and nothing without the key', () => {
  const on = classesOf(['card-tag: neutral large']);
  const off = classesOf([]);
  assert.ok(on.length >= 2);
  for (const cls of on) assert.ok(cls.includes('card-tag-neutral') && cls.includes('card-tag-large'), cls.join(' '));
  for (const cls of off) assert.ok(!cls.some((c) => CARD_TAG_TOKENS.includes(c)), cls.join(' '));
});

test('engine: a slide\'s word evicts the deck\'s on its own axis only', () => {
  const body = `${DECISION}\n\n---\n\n<!-- @meta{layout=decision, class=card-tag-color} -->\n\n## Two\n\n- A\n  - b\n\n---\n\n<!-- @meta{class=card-tag-small} -->\n\n## Three\n\nProse.`;
  const [one, two, three] = classesOf(['card-tag: neutral large'], body);
  assert.ok(one.includes('card-tag-neutral') && one.includes('card-tag-large'), one.join(' '));
  // color replaced, size kept
  assert.ok(two.includes('card-tag-color') && !two.includes('card-tag-neutral') && two.includes('card-tag-large'), two.join(' '));
  // size replaced, color kept
  assert.ok(three.includes('card-tag-small') && !three.includes('card-tag-large') && three.includes('card-tag-neutral'), three.join(' '));
});

test('engine: placement and alignment evict on their own axes too', () => {
  const body = `${DECISION}\n\n---\n\n<!-- @meta{layout=decision, class=card-tag-foot} -->\n\n## Two\n\n- A\n  - b\n\n---\n\n<!-- @meta{layout=decision, class=card-tag-end} -->\n\n## Three\n\n- A\n  - b`;
  const [one, two, three] = classesOf(['card-tag: band center neutral'], body);
  assert.ok(['card-tag-band', 'card-tag-center', 'card-tag-neutral'].every((c) => one.includes(c)), one.join(' '));
  assert.ok(two.includes('card-tag-foot') && !two.includes('card-tag-band') && two.includes('card-tag-center'), two.join(' '));
  assert.ok(three.includes('card-tag-end') && !three.includes('card-tag-center') && three.includes('card-tag-band'), three.join(' '));
});

test('engine: a slide\'s own band is its placement, so a deck placement word cannot undo it', () => {
  const body = `<!-- @meta{layout=decision, class=card-tag-band} -->\n\n## One\n\n- A\n  - b\n\n---\n\n<!-- @meta{layout=decision} -->\n\n## Two\n\n- A\n  - b`;
  const [one, two] = classesOf(['card-tag: corner neutral'], body);
  assert.ok(!one.includes('card-tag-corner') && one.includes('card-tag-band') && one.includes('card-tag-neutral'), one.join(' '));
  assert.ok(two.includes('card-tag-corner'), two.join(' '));
  const { slideCardTagAxes } = require(path.join(ROOT, 'lib/core/resolve-card-tag.js'));
  assert.deepEqual([...slideCardTagAxes(['decision', 'card-tag-band', 'card-tag-large'])].sort(), ['placement', 'size']);
  assert.deepEqual([...slideCardTagAxes(['decision', 'banner-tag'])], [], 'the pre-1.0 band word fills no axis');
});

test('lint: an unknown word and a doubled axis warn; a clean value is silent', () => {
  const found = (fm) => lintText(deck(fm)).filter((f) => f.rule === 'unknown-card-tag');
  assert.equal(found(['card-tag: neutral large']).length, 0);
  assert.equal(found(['card-tag: "bare small" # quiet']).length, 0);
  assert.equal(found(['card-tag: band center neutral large']).length, 0, 'placement and alignment are shipped words');
  assert.equal(found(['card-tag: huge']).length, 1);
  assert.equal(found(['card-tag: neutral bare']).length, 1);
  const twoPlaces = found(['card-tag: foot notch']);
  assert.equal(twoPlaces.length, 1);
  assert.match(twoPlaces[0].message, /two placement values/);
  assert.match(found(['card-tag: start end'])[0].message, /two text alignment values/);
});

test('lint: `card-tag-*` classes are a closed vocabulary', () => {
  const unknown = (cls) => lintText(`---\npalette: indaco\n---\n\n<!-- @meta{class=decision ${cls}} -->\n\n## A\n\n- B\n  - c\n`)
    .filter((f) => f.rule === 'unknown-class').map((f) => f.classToken);
  assert.deepEqual(unknown('card-tag-neutral card-tag-large'), []);
  assert.deepEqual(unknown('card-tag-color card-tag-regular'), []);
  assert.deepEqual(unknown('card-tag-foot card-tag-center'), []);
  assert.deepEqual(unknown('tag-side'), ['tag-side']);
  assert.deepEqual(unknown('tag-huge'), ['tag-huge']);
});

test('css: the register re-points tokens only, and sets the pair on the tag itself', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.card-tag.css'), 'utf8');
  assert.match(css, /section\.card-tag-small\s*\{\s*--card-tag-scale:\s*0\.85;\s*\}/);
  assert.match(css, /section\.card-tag-large\s*\{\s*--card-tag-scale:\s*1\.2;\s*\}/);
  // The pair is declared on the tag (pseudo-element / lifted label), not on the card, so it
  // beats decision's per-card pair by being the element's own value.
  const plain = css.match(/((?:section\.card-tag-neutral[^{,]*,\s*)+section\.card-tag-neutral[^{]*)\{([^}]*)\}/);
  assert.ok(plain, 'a card-tag-neutral rule exists');
  assert.match(plain[1], /li::before/);
  assert.match(plain[1], /li > \.lat-label:first-child/);
  assert.match(plain[2], /--card-tag-fill:\s*var\(--bg\)/);
  assert.match(plain[2], /--card-tag-ink:\s*var\(--text-body\)/);
  const none = css.match(/((?:section\.card-tag-bare[^{,]*,\s*)+section\.card-tag-bare[^{]*)\{([^}]*)\}/);
  assert.ok(none, 'a card-tag-bare rule exists');
  assert.match(none[2], /--card-tag-fill:\s*transparent/);
  assert.match(none[2], /--card-tag-ink:\s*var\(--text-secondary\)/);
});

test('lint: a comment-only value is silent (tag: and backdrop: alike)', () => {
  const found = (fm) => lintText(deck(fm)).filter((f) => f.rule === 'unknown-card-tag' || f.rule === 'unknown-backdrop');
  assert.deepEqual(found(['tag: # todo', 'backdrop: # todo']), []);
});

test('lint: two words on one axis on a slide conflict; one word per axis is clean', () => {
  const conflicts = (cls) => lintText(`---\npalette: indaco\n---\n\n<!-- @meta{class=cards-grid ${cls}} -->\n\n## A\n\n1. B\n   - c\n`)
    .filter((f) => f.rule === 'conflicting-variants').map((f) => f.classToken);
  assert.deepEqual(conflicts('card-tag-neutral card-tag-bare'), ['card-tag-bare']);
  assert.deepEqual(conflicts('card-tag-small card-tag-large'), ['card-tag-large']);
  assert.deepEqual(conflicts('card-tag-neutral card-tag-large'), []);
  assert.deepEqual(conflicts('card-tag-foot card-tag-notch'), ['card-tag-notch']);
  assert.deepEqual(conflicts('card-tag-start card-tag-end'), ['card-tag-end']);
  assert.deepEqual(conflicts('card-tag-band card-tag-center card-tag-neutral card-tag-small'), []);
});

test('css: every placement and alignment word has a rule on every tagged layout', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.card-tag.css'), 'utf8');
  const layouts = ['cards-grid', 'cards-stack', 'decision', 'compare-prose', 'split-compare', 'list-steps'];
  for (const word of ['foot', 'notch', 'band']) {
    for (const l of layouts) {
      assert.match(css, new RegExp(`section(?:\\.card-tag-${word}|:is\\(\\.card-tag-${word}, [^{]*?\\)\\))\\.${l}[^{]*(::before|\\.lat-label:first-child)`), `${word} on ${l}`);
    }
  }
  // list-steps' inline label is its own rule (the bare STEP 01 text), so this covers the other five
  for (const l of layouts.filter((x) => x !== 'list-steps')) {
    assert.match(css, new RegExp(`section\\.card-tag-inline\\.${l}[^{]*(::before|\\.lat-label:first-child)`), `inline on ${l}`);
  }
  // corner is native everywhere, list-steps included (2026-12-07): its box recipe applies unless the
  // slide asks for the inline label, or it is a capsule no boxed placement word has moved
  assert.match(css, /section\.list-steps:not\([^)]*\.card-tag-inline\):where\(:not\(\.capsule:not\(\.card-tag-corner, \.card-tag-foot, \.card-tag-notch, \.card-tag-band\)\)\) ol[^{]*li::before\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /section\.card-tag-center\s*\{\s*--card-tag-lead:\s*0\.5;\s*--card-tag-align:\s*center;\s*\}/);
  assert.match(css, /section\.card-tag-end\s*\{\s*--card-tag-lead:\s*1;\s*--card-tag-align:\s*end;\s*\}/);
  // the pre-1.0 band word draws nothing
  assert.doesNotMatch(css, /\.banner-tag/);
});

test('css: list-steps capsule reads the card-tag pair and size, so the register reaches it', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/components/progression/list-steps/list-steps.styles.css'), 'utf8');
  const pill = css.match(/section\.list-steps\.capsule ol(?::where\(\.cell-stage > \*\))? > li::before\s*\{([^}]*)\}/);
  assert.ok(pill, 'the capsule pill rule exists');
  assert.match(pill[1], /background:\s*var\(--card-tag-fill/);
  assert.match(pill[1], /color:\s*var\(--card-tag-ink/);
  assert.match(pill[1], /font-size:\s*var\(--card-tag-fs\)/);
  // The categorical cycle sets the pair on the CARD (so a register word on the tag wins), never on
  // the tag itself. Since 2026-12-07 it is every list-steps card's, not only capsule's.
  assert.doesNotMatch(css, /li:nth-child\([^)]*\)::before\s*\{[^}]*background/);
  assert.match(css, /section\.list-steps ol:where\(\.cell-stage > \*\) > li\s*\{\s*--card-tag-ink:\s*var\(--on-cat\)/);
  assert.match(css, /section\.list-steps ol:where\(\.cell-stage > \*\) > li:nth-child\(8n\+1\)\s*\{\s*--card-tag-fill:\s*var\(--ls-cat-1\)/);
  assert.match(css, /section\.list-steps ol:where\(\.cell-stage > \*\)\s*\{\s*--ls-cat-1:\s*var\(--cat-1\)/);
  // never the bare mark, a pale tint on a dark canvas (2026-12-07-categorical-solid-fill.md)
  assert.doesNotMatch(css, /--(?:ls-cat-\d|card-tag-fill):\s*var\(--cat-\d-edge\)/);
  assert.doesNotMatch(css, /capsule[^{]*\{[^}]*--cat-\d-pale/, 'capsule is on the saturated tier (owner Q4)');
  // The pill is the kernel's inline chip: em padding with the equal-size shims, centered.
  assert.match(pill[1], /--card-tag-shim-x/);
  assert.match(css, /section\.capsule:where\(\.list-steps\)\s*\{\s*--card-tag-lead:\s*0\.5;/);
});

test('css: a list-steps list that starts past 1 rotates the cycle, so a step keeps its color', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/components/progression/list-steps/list-steps.styles.css'), 'utf8');
  // start N → slot 1 wears cat-N: every start from 2 to 16, on `start`, never on the inline style
  for (let start = 2; start <= 16; start++) {
    const cat = ((start - 1) % 8) + 1;
    const rule = css.match(new RegExp(`section\\.list-steps ol:where\\(\\.cell-stage > \\*\\):is\\([^{]*\\[start="${start}"\\][^{]*\\{([^}]*)\\}`));
    if (start === 9) { assert.equal(rule, null, 'start 9 is a full turn: the default slots'); continue; }
    assert.ok(rule, `start ${start}`);
    assert.match(rule[1], new RegExp(`--ls-cat-1:\\s*var\\(--cat-${cat}\\)`), `start ${start} → cat-${cat}`);
  }
  // a quoted `:` or `;` in an attribute selector is mangled by the slide scoper (lib/engine/css.js)
  assert.doesNotMatch(css, /\[style\*=/);
});

test('css: card-tag-accent puts the accent pair on the tag itself, so it beats a component cycle', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.card-tag.css'), 'utf8');
  const rule = css.match(/section\.card-tag-accent li::before,[^{]*\{([^}]*)\}/);
  assert.ok(rule, 'the accent rule exists');
  assert.match(rule[1], /--card-tag-fill:\s*var\(--accent\)/);
  assert.match(rule[1], /--card-tag-ink:\s*var\(--on-accent/);
});

/* ── The runtime's own mirror, from a baked block (the export path) ──────────────────── */

const RUNTIME_BUNDLE = path.join(ROOT, 'dist', 'lattice-runtime.js');
const { frontMatterBlock } = require(path.join(ROOT, 'lib/core/deck-front-matter.js'));

function renderRuntimeBaked(deckSource, markup) {
  const bundle = fs.readFileSync(RUNTIME_BUNDLE, 'utf8');
  // CONTENT, not mtime: the size axis list is the fingerprint of the register in the bundle.
  assert.ok(/"small", *"regular", *"large"/.test(bundle),
    'dist/lattice-runtime.js predates the card-tag register — run `npm run runtime:build` and re-run.');
  const dom = new JSDOM(
    `<!DOCTYPE html><html><head></head><body>${markup}${frontMatterBlock(deckSource)}</body></html>`,
    { url: 'https://example.test/deck.html', runScripts: 'dangerously', pretendToBeVisual: true },
  );
  dom.window.fetch = () => Promise.reject(new Error('baked: no fetch expected'));
  const el = dom.window.document.createElement('script');
  el.textContent = bundle;
  dom.window.document.body.appendChild(el);
  return new Promise((r) => setTimeout(() => r(dom.window.document), 1000));
}

test('runtime: stamps the tokens from a baked block, and evicts per axis', async () => {
  const markup = '<section class="content"><h2>One</h2></section>'
    + '<section class="content card-tag-bare card-tag-foot"><h2>Two</h2></section>';
  const on = await renderRuntimeBaked(deck(['card-tag: neutral large band center']), markup);
  const off = await renderRuntimeBaked(deck([]), markup);
  const [a, b] = [...on.querySelectorAll('section')].map((s) => s.className.split(/\s+/));
  assert.ok(a.includes('card-tag-neutral') && a.includes('card-tag-large'), a.join(' '));
  assert.ok(b.includes('card-tag-bare') && !b.includes('card-tag-neutral') && b.includes('card-tag-large'), b.join(' '));
  assert.ok(a.includes('card-tag-band') && a.includes('card-tag-center'), a.join(' '));
  assert.ok(b.includes('card-tag-foot') && !b.includes('card-tag-band') && b.includes('card-tag-center'), b.join(' '));
  const offCls = [...off.querySelectorAll('section')].map((s) => s.className).join(' | ');
  assert.ok(!/tag-(neutral|large)/.test(offCls), `control: ${offCls}`);
});

/* ── tag-budget: a label fits one line of its tag, for the cards in its row ─────────── */

const budgetDeck = (cls, labels, fm = []) => ['---', 'palette: indaco', ...fm, '---', '', `<!-- @meta{class=${cls}} -->`, '', '## A',
  '', ...labels.flatMap((l) => [`- ${l}`, '  - body']), ''].join('\n');
const overBudget = (...args) => lintText(budgetDeck(...args)).filter((f) => f.rule === 'tag-budget');

test('lint: the one-line budget follows the card count and the tag size', () => {
  const { tagLineBudget } = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
  assert.deepEqual([2, 3, 4].map((n) => tagLineBudget(n, 1)), [49, 33, 24]);
  assert.deepEqual([2, 3, 4].map((n) => tagLineBudget(n, 1.2)), [40, 27, 20]);
  assert.equal(tagLineBudget(6, 1), 16, 'a wider row scales the 4-card figure down');
  const long = 'Why not buy from either shortlisted vendor';   // 42 characters, the owner's screenshot
  assert.equal(overBudget('decision', ['Build', long, 'Why not delay']).length, 1, '3 cards: 33 fit, 42 wraps');
  assert.match(overBudget('decision', ['Build', long, 'Why not delay'])[0].message, /over 33 it wraps/);
  assert.equal(overBudget('decision', ['Build', long]).length, 0, '2 cards: 49 fit');
  assert.equal(overBudget('decision card-tag-large', ['Build', 'x'.repeat(28), 'y']).length, 1, 'card-tag-large: 27 fit');
  assert.equal(overBudget('decision', ['Build', 'x'.repeat(28), 'y'], ['card-tag: large']).length, 1, 'the deck tag: size counts');
  assert.equal(overBudget('decision card-tag-regular', ['Build', 'x'.repeat(28), 'y'], ['card-tag: large']).length, 0,
    'a slide size word evicts the deck\'s');
});

test('lint: a band gets two lines; axis labels and other layouts are not tags', () => {
  const long = 'Why not buy from either shortlisted vendor';
  assert.equal(overBudget('decision card-tag-band', ['Build', long, 'Why not delay']).length, 0, '42 fits two lines of 33');
  assert.equal(overBudget('decision card-tag-band', ['Build', 'x'.repeat(67), 'y']).length, 1);
  assert.equal(overBudget('decision', ['Build', long, 'Why not delay'], ['card-tag: band']).length, 0, 'so is the deck word');
  assert.equal(overBudget('decision card-tag-band', ['Build', long, 'Why not delay'], ['card-tag: corner']).length, 0,
    'a deck placement word does not undo the slide\'s own band');
  assert.equal(overBudget('decision banner-tag', ['Build', long, 'Why not delay']).length, 1, 'the pre-1.0 band word is no band');
  assert.equal(overBudget('compare-prose axis', ['x'.repeat(60), 'y']).length, 0);
  assert.equal(overBudget('cards-grid', ['x'.repeat(60), 'y']).length, 0);
  // A list item with no body is not a tag.
  assert.equal(lintText(['---', 'palette: indaco', '---', '', '<!-- @meta{layout=decision} -->', '', '## A', '',
    `- ${'x'.repeat(60)}`, '- y', ''].join('\n')).filter((f) => f.rule === 'tag-budget').length, 0);
});

test('lint: tag-budget reads what renders, not the raw source', () => {
  // A deck `class: decision` is refused by the engine, so a cards-grid slide is not a decision.
  const refused = ['---', 'palette: indaco', 'class: decision', '---', '', '<!-- @meta{layout=cards-grid} -->', '', '## A', '',
    `- ${'x'.repeat(60)}`, '  - body', '- y', '  - body', ''].join('\n');
  assert.equal(lintText(refused).filter((f) => f.rule === 'tag-budget').length, 0);
  // A link counts by its text.
  assert.equal(overBudget('decision', ['[Build](https://example.com/a/very/long/path/that/is/not/the/label)', 'y', 'z']).length, 0);
  // A lazy continuation line is prose, so the item lifts no tag.
  const lazy = ['---', 'palette: indaco', '---', '', '<!-- @meta{layout=decision} -->', '', '## A', '',
    `- ${'x'.repeat(60)}`, '  continued prose', '- y', '  - body', ''].join('\n');
  assert.equal(lintText(lazy).filter((f) => f.rule === 'tag-budget').length, 0);
});

test('lint: tag-budget follows the label lift — continuation lines, tab indents, card-tag-small', () => {
  const { tagLineBudget } = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
  const deckOf = (body) => ['---', 'palette: indaco', '---', '', '<!-- @meta{layout=decision} -->', '', '## A', '', ...body, ''].join('\n');
  const found = (body) => lintText(deckOf(body)).filter((f) => f.rule === 'tag-budget');
  // A lazy continuation line joins the label the engine lifts, so it counts.
  assert.equal(found(['- Short label', '  and a lazy continuation that runs long', '  - body', '- y', '  - body', '- z', '  - body']).length, 1);
  // A nested list indented by a tab still makes a tag.
  assert.equal(found([`- ${'x'.repeat(40)}`, '\t- body', '- y', '\t- body', '- z', '\t- body']).length, 1);
  // A small tag holds more: 33 / 0.85 = 38 characters with 3 cards.
  assert.equal(tagLineBudget(3, 0.85), 38);
  const small = ['---', 'palette: indaco', '---', '', '<!-- @meta{layout=decision, class=card-tag-small} -->', '', '## A', '',
    `- ${'x'.repeat(36)}`, '  - body', '- y', '  - body', '- z', '  - body', ''].join('\n');
  assert.equal(lintText(small).filter((f) => f.rule === 'tag-budget').length, 0);
});

// Failing arm: drop the `banner-tag` row from lint-core's renamed-class table and the finding loses its fix: the test fails.
test('lint: the pre-1.0 banner-tag is an unknown-class error whose fix writes card-tag-band; capsule is clean', () => {
  const found = (cls, body = '- A\n  - b\n- B\n  - c') =>
    lintText(`---\npalette: indaco\n---\n\n<!-- @meta{class=${cls}} -->\n\n## A\n\n${body}\n`).filter((f) => f.classToken === 'banner-tag');
  const [f] = found('decision banner-tag');
  assert.equal(f.rule, 'unknown-class');
  assert.equal(f.severity, 'error');
  assert.equal(f.autofixable, true);
  assert.match(f.message, /card-tag-band/);
  assert.equal(found('decision card-tag-band').length, 0);
  // `capsule` is a documented list-steps modifier, not an old name (owner, 2026-10-06).
  assert.equal(found('list-steps capsule', '1. A\n   - b\n2. B\n   - c').length, 0);
});

test('engine: card-tag-band draws through the band placement rules', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.card-tag.css'), 'utf8');
  assert.match(css, /section\.card-tag-band\.decision/);
  assert.doesNotMatch(css, /banner-tag/);
});

test('kernel and lint agree on a YAML flow list', () => {
  assert.deepEqual(cardTagClasses('[neutral, large]'), ['card-tag-neutral', 'card-tag-large']);
  const found = lintText(deck(['tag: [neutral, large]'])).filter((f) => f.rule === 'unknown-card-tag');
  assert.deepEqual(found, []);
});

test('lint: the retired `card-tag: none` is flagged with a fix to `bare`', () => {
  const found = lintText(deck(['card-tag: none small'])).filter((f) => f.rule === 'unknown-card-tag');
  assert.equal(found.length, 1);
  assert.match(found[0].message, /bare/);
});

// The checker on #3873: a rename beside its own new word drops the old word instead of writing the new one twice.
test('lint: banner-tag beside card-tag-band is removed, not doubled', () => {
  const { applyAllFixes } = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
  const { buildVocab } = require(path.join(ROOT, 'lib/authoring/lint'));
  for (const cls of ['banner-tag card-tag-band', 'card-tag-band banner-tag']) {
    const out = applyAllFixes(`---\npalette: indaco\n---\n\n<!-- @meta{layout=decision, class=${cls}} -->\n\n## A claim here.\n\n- A\n  - b\n- B\n  - c\n`, buildVocab());
    assert.match(out, /class=card-tag-band\}/, cls);
  }
  // Only the class list counts: a comment or another attribute that names the new word leaves the rename a rename.
  const deck = (meta) => `---\npalette: indaco\n---\n\n<!-- @meta{layout=decision, ${meta}} -->\n\n## A claim here.\n\n- A\n  - b\n- B\n  - c\n`;
  assert.match(applyAllFixes(deck('class=compact banner-tag, footer="see card-tag-band"'), buildVocab()), /class=compact card-tag-band, footer=/);
  assert.match(applyAllFixes(deck('class=card-tag-band banner-tag, footer="x"'), buildVocab()), /class=card-tag-band, footer="x"/);
  const fm = (cls) => applyAllFixes(`---\npalette: indaco\nclass: ${cls}\n---\n\n## H.\n`, buildVocab());
  assert.match(fm('banner-tag # was card-tag-band'), /class: card-tag-band # was card-tag-band/);
  assert.match(fm('[card-tag-band, banner-tag]'), /class: \[card-tag-band\]/);
  assert.match(fm('[banner-tag, card-tag-band]'), /class: \[card-tag-band\]/);
});
