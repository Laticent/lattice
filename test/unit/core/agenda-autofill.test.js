const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { fillAutoAgenda: fillKernel, autoAgendaPlan } = require('../../../lib/core/agenda-autofill');
const { SOURCE_CTX } = require('../../../lib/engine/source-hooks.js');
const { compileSource } = require('../../../lib/plugins/meta/meta.source.mjs');
const { readInternal } = require('../../../lib/core/meta-internal.mjs');
// The kernel runs AFTER the door (lib/engine/index.js), on its internal comments. These tests write records, run the
// door, fill, and read each internal comment back as a one-line class comment, so a finding reads as the slide's class.
const fillAutoAgenda = (src) => {
  const compiled = compileSource(src, SOURCE_CTX).source;
  const out = fillKernel(compiled);
  if (out === compiled) return src;
  return out.replace(/<!-- lat-meta:[^\n]*?-->|<!-- lat-meta:[\s\S]*?-->/g, (c) => {
    const r = readInternal(c);
    const extra = c.split('\n').length - 1;
    return r && Object.keys(r.d).join() === 'class' ? `<!-- _class: ${r.d.class} -->${'\n'.repeat(extra)}` : c;
  });
};
const { agendaLintPlan } = require('../../../lib/authoring/lint-core');
const { createEngine } = require('../../../lib/engine');

// An empty agenda fills itself from the deck's dividers (engineering/decisions/2026-11-08-agenda-styles-and-autofill.md).

const ROOT = path.join(__dirname, '..', '..', '..');
const slide = (cls, body) => `<!-- @meta{class=${cls}} -->\n\n${body}`;
const deck = (...slides) => `---\npalette: indaco\n---\n\n${slides.join('\n\n---\n\n')}\n`;

const DIVIDERS = [
  slide('divider', '`Section 01`\n\n## The quarter in four numbers.'),
  slide('list', '## Body.\n\n- One\n- Two'),
  slide('divider', '## Where growth leaked'),
];

test('an empty agenda gets one numbered item per divider, the closing period dropped', () => {
  const src = deck('# Title', slide('agenda', '## What we will cover.'), ...DIVIDERS);
  const out = fillAutoAgenda(src);
  assert.match(out, /## What we will cover\.\n\n1\. The quarter in four numbers\n2\. Where growth leaked\n/);
});

test('a hand-written list always wins: the source comes back as the same string', () => {
  const src = deck(slide('agenda', '## Agenda.\n\n1. Something else\n2. Entirely'), ...DIVIDERS);
  assert.equal(fillAutoAgenda(src), src);
});

test('a bullet list counts as the author\'s list too', () => {
  const src = deck(slide('agenda', '## Agenda.\n\n- Mine'), ...DIVIDERS);
  assert.equal(fillAutoAgenda(src), src);
});

test('no agenda, or fewer than two dividers: nothing changes', () => {
  const none = deck('# Title', ...DIVIDERS);
  assert.equal(fillAutoAgenda(none), none);
  const one = deck(slide('agenda', '## Agenda.'), DIVIDERS[0]);
  assert.equal(fillAutoAgenda(one), one);
});

test('a reprise inside section k gains progress-k; one before the first divider gains none', () => {
  const src = deck(slide('agenda', '## Up next.'), DIVIDERS[0], slide('agenda', '## Where we are.'), DIVIDERS[2]);
  const out = fillAutoAgenda(src);
  assert.match(out, /<!-- _class: agenda agenda-pages -->\n\n## Up next\./);
  assert.match(out, /<!-- _class: agenda progress-1 agenda-pages -->\n\n## Where we are\./);
});

test('an author\'s own progress-N is kept', () => {
  const src = deck(DIVIDERS[0], slide('agenda progress-2', '## Where we are.'), DIVIDERS[2]);
  assert.match(fillAutoAgenda(src), /<!-- _class: agenda progress-2 agenda-pages -->/);
});

test('a hidden divider opens no section, and a divider in a code fence is code', () => {
  const src = deck(
    slide('agenda', '## Agenda.'),
    DIVIDERS[0],
    '<!-- @meta{layout=divider} -->\n<!-- @meta{hide} -->\n\n## Cut for time',
    slide('list', '## Example.\n\n```md\n<!-- @meta{layout=divider} -->\n## Not a section\n```'),
    DIVIDERS[2],
  );
  const out = fillAutoAgenda(src);
  assert.match(out, /1\. The quarter in four numbers\n2\. Where growth leaked\n/);
  assert.doesNotMatch(out, /\d\. (Cut for time|Not a section)/);
});

test('a running global `class: agenda` is filled but never given progress (it would carry to later slides)', () => {
  const src = `---\npalette: indaco\n---\n\n<!-- @meta{layout=agenda, carry} -->\n\n## Agenda.\n\n---\n\n${DIVIDERS.join('\n\n---\n\n')}\n`;
  const out = fillAutoAgenda(src);
  assert.doesNotMatch(out, /progress-/);
});

test('a quoted class in the record gains its progress like a bare one', () => {
  const src = deck(DIVIDERS[0], slide('"agenda"', '## Where we are.'), DIVIDERS[2]);
  assert.match(fillAutoAgenda(src), /<!-- _class: agenda progress-1 agenda-pages -->/);
});

test('a record spread over several lines still gains its progress, on the same lines', () => {
  const src = deck(DIVIDERS[0], '<!-- @meta{layout=agenda\n} -->\n\n## Where we are.', DIVIDERS[2]);
  assert.match(fillAutoAgenda(src), /<!-- _class: agenda progress-1 agenda-pages -->\n\n\n## Where we are\./);
});

test('a divider heading that starts with a block marker stays one item of text', () => {
  const src = deck(slide('agenda', '## A.'), slide('divider', '## 1. Introduction'), slide('divider', '## - Draft notes'), slide('divider', '## # Hash'));
  const out = fillAutoAgenda(src);
  assert.match(out, /1\. 1\\\. Introduction\n2\. \\- Draft notes\n3\. \\# Hash\n/);
  // The engine fills the record deck itself (the kernel runs after its door).
  const { html } = createEngine().render(src, 'indaco');
  const agenda = html.split('<section').find((s) => /class="[^"]*\bagenda\b/.test(s));
  assert.equal((agenda.match(/<li\b/g) || []).length, 3, 'three items, none nested');
  assert.doesNotMatch(agenda, /<ol[^>]*>[\s\S]*<ol|<ul|<h1/);
});

test('only a directive the ENGINE reads fills: two comments on one line, or a front-matter class, do not', () => {
  for (const src of [
    deck('<!-- @meta{paginate=false} --> <!-- @meta{layout=agenda} -->\n\n## A.', ...DIVIDERS),
    deck('<!-- @meta{layout=agenda} --> x\n\n## A.', ...DIVIDERS),
    `---\nclass: agenda\n---\n\n# T\n\n---\n\n${DIVIDERS.join('\n\n---\n\n')}\n`,
  ]) assert.equal(fillAutoAgenda(src), src);
});

test('the fill is idempotent: a filled deck fills to itself', () => {
  const src = deck(slide('agenda', '## Agenda.'), ...DIVIDERS);
  const once = fillKernel(compileSource(src, SOURCE_CTX).source);
  assert.notEqual(once, compileSource(src, SOURCE_CTX).source);
  assert.equal(fillKernel(once), once);
});

test('the Q3 board fixture: emptying its agenda and filling it reproduces the hand-written list', () => {
  const src = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'q3-board-review.md'), 'utf8');
  const emptied = src.replace(/(<!-- @meta\{layout=agenda\} -->[\s\S]*?\n)((?:\d+\. .*\n)+)/, '$1');
  assert.notEqual(emptied, src);
  // The list it fills is the hand-written one, item for item.
  const items = (s) => s.match(/(?:^\d+\. .*\n)+/m)?.[0];
  assert.ok(items(src));
  assert.equal(items(fillAutoAgenda(emptied)), items(src));
});

test('the engine renders the filled list, so every surface the engine draws shows it', () => {
  const src = deck(slide('agenda', '## Agenda.'), ...DIVIDERS);
  const { html } = createEngine().render(src, 'indaco');
  const agenda = html.split('<section').find((s) => /class="[^"]*\bagenda\b/.test(s));
  assert.ok(agenda, 'an agenda section renders');
  assert.match(agenda, /<ol[\s\S]*The quarter in four numbers[\s\S]*Where growth leaked[\s\S]*<\/ol>/);
});

// The linter reads the same facts through its own boundary parser (the build forbids it the engine's),
// so the two readings are pinned here over every committed deck that names an agenda, plus the cases above.
test('the lint plan and the kernel agree on every empty agenda and the section count', () => {
  const decks = [
    deck(slide('agenda', '## A.'), ...DIVIDERS),
    deck(slide('agenda', '## A.'), DIVIDERS[0]),
    deck(slide('agenda', '## A.'), DIVIDERS[0], '<!-- @meta{layout=divider} -->\n<!-- @meta{hide} -->\n\n## Cut', DIVIDERS[2]),
    deck(slide('agenda', '## A.'), slide('list', '```md\n<!-- @meta{layout=divider} -->\n## No\n```'), DIVIDERS[0]),
    deck(slide('agenda', '## A.\n\n<!-- a note -->'), ...DIVIDERS),
    // The checker's divergence cases (2026-11-08): a nested hide, a list inside an HTML block, two comments on one
    // line, a comment with text after it, a front-matter `class: agenda`, a multi-line directive.
    deck(slide('agenda', '## A.'), DIVIDERS[0], '<!-- @meta{layout=divider} -->\n\n> <!-- @meta{hide} -->\n\n## Shown', DIVIDERS[2]),
    deck(slide('agenda', '## A.\n\n<div>\n- a\n- b\n</div>'), ...DIVIDERS),
    deck('<!-- @meta{paginate=false} --> <!-- @meta{layout=agenda} -->\n\n## A.', ...DIVIDERS),
    deck('<!-- @meta{layout=agenda} --> x\n\n## A.', ...DIVIDERS),
    `---\nclass: agenda\n---\n\n# T\n\n---\n\n${DIVIDERS.join('\n\n---\n\n')}\n`,
    deck('<!--\n_class: agenda\n-->\n\n## A.', ...DIVIDERS),
  ];
  for (const dir of ['examples', 'exemplars', 'test/fixtures']) {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : (e.name.endsWith('.md') && !e.name.endsWith('.tmp.md')) ? [path.join(d, e.name)] : []));
    for (const f of walk(path.join(ROOT, dir))) {
      const s = fs.readFileSync(f, 'utf8');
      // A comment (`_class: agenda`) or a record (`@meta{agenda}`, `@meta{layout=agenda}`) names the layout.
      if (/(?:_?class\s*:|\b(?:layout|class)\s*=)[^\n]*\bagenda\b|@meta\{\s*agenda\b/.test(s)) decks.push(s);
    }
  }
  assert.ok(decks.length > 15, `read ${decks.length} decks`);
  for (const src of decks) {
    const kernel = autoAgendaPlan(src).map((p) => ({ slide: p.slide, fills: p.items.length > 0 }));
    const lint = agendaLintPlan(src).map((p) => ({ slide: p.slide, fills: p.sections >= 2 }));
    assert.deepEqual(lint, kernel, src.slice(0, 200));
  }
});

test('a `divider light` counts as a section in the fill, the lint and the numbered dividers alike (the #4141 checker)', () => {
  // The agenda's items must agree with the section numbers the numbered dividers stamp (lib/core/section-index.js), and
  // both count a light divider. Skipping it in the fill alone made "Two" item 2 of the agenda but section 03 on its slide.
  const src = deck(slide('agenda', '## Agenda.'), slide('divider numbered', '# One'), slide('divider light numbered', '# A pause'), slide('divider numbered', '# Two'));
  const plan = autoAgendaPlan(src);
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].items, ['One', 'A pause', 'Two']);
  assert.equal(agendaLintPlan(src)[0].sections, 3);
  const { html } = createEngine().render(src, 'indaco');
  assert.deepEqual([...html.matchAll(/data-lat-section="(\d+)"/g)].map((m) => m[1]), ['01', '02', '03']);
});

// ── The deck `agenda:` register (lib/core/resolve-agenda.js) ─────────────────────────────────────
const withAgenda = (line, ...slides) => deck(...slides).replace('palette: indaco', `palette: indaco\n${line}`);

test('agenda: circles styles every agenda that names no style, an authored one included, and leaves its list alone', () => {
  const src = withAgenda('agenda: circles', slide('agenda', '## Written.\n\n1. Mine\n2. Ours'), slide('agenda', '## Filled.'), ...DIVIDERS);
  const out = fillAutoAgenda(src);
  assert.match(out, /<!-- _class: agenda circles -->\n\n## Written\.\n\n1\. Mine\n2\. Ours/);
  assert.match(out, /<!-- _class: agenda circles agenda-pages -->\n\n## Filled\./);
});

test('a slide\'s own style wins over the deck\'s; agenda-contents keeps the ledger; agenda-checks reads as checks', () => {
  const src = withAgenda('agenda: circles', slide('agenda checks', '## A.\n\n1. x'), slide('agenda agenda-contents', '## B.\n\n1. x'), slide('agenda agenda-checks', '## C.\n\n1. x'), ...DIVIDERS);
  const out = fillAutoAgenda(src);
  assert.match(out, /<!-- _class: agenda checks -->\n\n## A\./);
  assert.match(out, /<!-- _class: agenda agenda-contents -->\n\n## B\./);
  assert.match(out, /<!-- _class: agenda agenda-checks checks -->\n\n## C\./);
});

test('agenda: no-pages fills the list without the page-number marker; a slide can say either way', () => {
  const off = fillAutoAgenda(withAgenda('agenda: no-pages', slide('agenda', '## A.'), ...DIVIDERS));
  assert.match(off, /<!-- _class: agenda -->\n\n## A\.\n\n1\./);
  const slideOff = fillAutoAgenda(deck(slide('agenda agenda-no-pages', '## A.'), ...DIVIDERS));
  assert.doesNotMatch(slideOff, /agenda-pages/);
  const slideOn = fillAutoAgenda(withAgenda('agenda: no-pages', slide('agenda agenda-pages', '## A.'), ...DIVIDERS));
  assert.match(slideOn, /<!-- _class: agenda agenda-pages -->/);
});

test('no-pages and with-pages are the agenda\'s own page-number switch: with-pages > no-pages > the register', () => {
  const off = fillAutoAgenda(deck(slide('agenda no-pages', '## A.'), ...DIVIDERS));
  assert.doesNotMatch(off, /agenda-pages/);
  const on = fillAutoAgenda(withAgenda('agenda: no-pages', slide('agenda with-pages', '## A.'), ...DIVIDERS));
  assert.match(on, /<!-- _class: agenda with-pages agenda-pages -->/);
  const both = fillAutoAgenda(deck(slide('agenda no-pages with-pages', '## A.'), ...DIVIDERS));
  assert.match(both, /agenda-pages/);
  // An agenda the author wrote takes page numbers only when it asks for them.
  const authored = fillAutoAgenda(deck(slide('agenda with-pages', '## A.\n\n1. Mine'), ...DIVIDERS));
  assert.match(authored, /<!-- _class: agenda with-pages agenda-pages -->/);
});

test('an authored agenda never gets the page-number marker, whatever the deck says', () => {
  const src = withAgenda('agenda: contents pages', slide('agenda', '## A.\n\n1. Mine'), ...DIVIDERS);
  assert.equal(fillAutoAgenda(src), src);
});

test('the engine prints each filled item\'s page: the slide its divider is, counting only shown slides', () => {
  const src = deck('# Title', slide('agenda', '## A.'), DIVIDERS[0], '<!-- @meta{hide} -->\n\nCut', DIVIDERS[1], DIVIDERS[2]);
  const { html } = createEngine().render(src, 'indaco');
  const agenda = html.split('<section').find((x) => /class="[^"]*\bagenda\b/.test(x));
  // Title 1, agenda 2, divider 3, the hidden slide not counted, list 4, divider 5.
  assert.deepEqual([...agenda.matchAll(/<code class="agenda-page"[^>]*>([^<]*)<\/code>/g)].map((m) => m[1]), ['p.3', 'p.5']);
});

test('no page numbers where the deck has none (`pagination: false`), and none on an authored agenda', () => {
  const off = deck(slide('agenda', '## A.'), ...DIVIDERS).replace('palette: indaco', 'palette: indaco\npagination: false');
  assert.doesNotMatch(createEngine().render(off, 'indaco').html, /class="agenda-page"/);
  const written = deck(slide('agenda', '## A.\n\n1. The quarter in four numbers\n2. Where growth leaked'), ...DIVIDERS);
  assert.doesNotMatch(createEngine().render(written, 'indaco').html, /class="agenda-page"/);
});

// ── The page-number pass's two arms, and the checker's findings (2026-11-08, second pass) ──────────
const { JSDOM } = require('jsdom');
const progress = require('../../../lib/forms/tile/progress/progress.transform.js');
const pagesOf = (root) => [...root.querySelectorAll('section.agenda')].map((s) => [...s.querySelectorAll('code.agenda-page')].map((c) => c.textContent));

test('an item that ends in its own page reference gets no second one, even on an agenda that asks for pages', () => {
  const src = deck(slide('agenda agenda-pages', '## A.\n\n1. The quarter in four numbers `p.12`\n2. Where growth leaked'), ...DIVIDERS);
  const { html } = createEngine().render(src, 'indaco');
  const agenda = html.split('<section').find((x) => /class="[^"]*\bagenda\b/.test(x));
  assert.equal((agenda.match(/<code\b/g) || []).length, 2, 'p.12 and one generated number, not three');
  // The row pass wraps the title and marks the author's own reference as the page reference.
  assert.match(agenda, /<span class="agenda-title">The quarter in four numbers<\/span><code class="agenda-page">p\.12<\/code>/);
});

test('the live-DOM arm (the Export-to-Marp runtime) prints the same numbers, once, on Lattice and Marpit numbering', () => {
  const src = deck('# Title', slide('agenda', '## A.'), DIVIDERS[0], DIVIDERS[1], DIVIDERS[2]);
  const { html } = createEngine().render(src, 'indaco');
  const want = pagesOf(new JSDOM(`<body>${html}</body>`).window.document);
  assert.deepEqual(want, [['p.3', 'p.5']]);
  for (const attr of ['data-lattice-pagination', 'data-marpit-pagination']) {
    // The engine's numbers taken back out, so the DOM arm has to find them itself.
    const bare = html.replace(/<code class="agenda-page"[^>]*>[^<]*<\/code>/g, '').replace(/data-lattice-pagination=/g, `${attr}=`);
    const d = new JSDOM(`<body>${bare}</body>`).window.document;
    for (const s of d.querySelectorAll('section')) s.setAttribute('data-lattice-slide', '');
    progress.applyToDom(d);
    progress.applyToDom(d); // idempotent
    assert.deepEqual(pagesOf(d), want, attr);
  }
});

test('a split run counts once, whether or not its pages carry a number', () => {
  const sec = (cls, extra = '', body = '') => `<section class="${cls}" ${extra}>${body}</section>`;
  const html = [
    sec('agenda agenda-pages form', 'data-lattice-pagination="1"', '<ol><li>A</li><li>B</li></ol>'),
    sec('list form silent', 'data-split-run="r1"'),
    sec('list form silent', 'data-split-run="r1"'),
    sec('divider', '', '<h2>A</h2>'),
    sec('list form', 'data-lattice-pagination="4"'),
    sec('divider', '', '<h2>B</h2>'),
  ].join('');
  const out = new JSDOM(`<body>${progress.applyToHtml(html)}</body>`).window.document;
  assert.deepEqual(pagesOf(out), [['p.3', 'p.5']]);
});

test('page numbers attach by NAME: a list reordered or renamed after the fill gets none (the red team, 2026-11-08)', () => {
  // The Marp bundle carries the filled list AND `agenda-pages` in its source, so a recipient can reorder it.
  const reordered = deck(slide('agenda agenda-pages', '## A.\n\n1. Where growth leaked\n2. The quarter in four numbers'), ...DIVIDERS);
  const renamed = deck(slide('agenda agenda-pages', '## A.\n\n1. Revenue\n2. Where growth leaked'), ...DIVIDERS);
  for (const src of [reordered, renamed]) {
    const { html } = createEngine().render(src, 'indaco');
    assert.doesNotMatch(html, /class="agenda-page"/);
    const d = new JSDOM(`<body>${html}</body>`).window.document;
    for (const sec of d.querySelectorAll('section')) sec.setAttribute('data-lattice-slide', '');
    progress.applyToDom(d);
    assert.equal(d.querySelectorAll('code.agenda-page').length, 0, 'the DOM arm agrees');
  }
  // The same names in the same order, written by hand with the marker, still get their pages.
  const inOrder = deck(slide('agenda agenda-pages', '## A.\n\n1. The quarter in four numbers\n2. Where growth leaked'), ...DIVIDERS);
  assert.match(createEngine().render(inOrder, 'indaco').html, /class="agenda-page" data-agenda-page="">p\.2</);
});

test('a section heading that ends in inline code keeps its page, and so does every other line (the checker, 2026-11-09)', () => {
  // The trailing `<code>` is part of the heading here, not a page reference, so it must neither fail the name
  // check for the whole list nor stop that line's own number.
  const divs = [slide('divider', '## Run `npm test`'), slide('list', '## Body.\n\n- One'), slide('divider', '## Ship it')];
  const { html } = createEngine().render(deck('# Title', slide('agenda', '## A.'), ...divs), 'indaco');
  const d = new JSDOM(`<body>${html}</body>`).window.document;
  assert.deepEqual(pagesOf(d), [['p.3', 'p.5']]);
  const bare = html.replace(/<code class="agenda-page"[^>]*>[^<]*<\/code>/g, '');
  const live = new JSDOM(`<body>${bare}</body>`).window.document;
  for (const s of live.querySelectorAll('section')) s.setAttribute('data-lattice-slide', '');
  progress.applyToDom(live);
  assert.deepEqual(pagesOf(live), [['p.3', 'p.5']], 'the DOM arm agrees');
});

test('a heading that ends in code AND carries its own page reference keeps both, and gets no second number (the checker, 2026-11-09)', () => {
  const divs = [slide('divider', '## Run `npm test`'), slide('list', '## Body.\n\n- One'), slide('divider', '## Ship it')];
  const src = deck('# Title', slide('agenda agenda-pages', '## A.\n\n1. Run `npm test` `p.12`\n2. Ship it'), ...divs);
  const { html } = createEngine().render(src, 'indaco');
  const d = new JSDOM(`<body>${html}</body>`).window.document;
  assert.deepEqual(pagesOf(d), [['p.12', 'p.5']], 'the author keeps p.12; the second line gets its page');
  const title = d.querySelector('section.agenda li .agenda-title');
  assert.equal(title.textContent, 'Run npm test', 'the heading\'s own code stays inside the title');
});

test('the agenda row: the title is one element with its own code inline, and the LAST code is the right column', () => {
  // examples/finish-backdrops.md writes this shape: a code in the title and a tag in the right column.
  const html = '<section class="agenda" data-lattice-slide><ol><li>Front matter declares <code>finish: atrium</code> <code>once</code></li><li>Plan <code>p.4</code></li><li>Plain words</li></ol></section>';
  const out = progress.applyToHtml(html);
  assert.match(out, /<li><span class="agenda-title">Front matter declares <code>finish: atrium<\/code><\/span><code class="agenda-page">once<\/code><\/li>/);
  assert.match(out, /<li><span class="agenda-title">Plan<\/span><code class="agenda-page">p\.4<\/code><\/li>/);
  assert.match(out, /<li><span class="agenda-title">Plain words<\/span><\/li>/);
  assert.equal(progress.applyToHtml(out), out, 'idempotent');
  const d = new JSDOM(`<body>${html}</body>`).window.document;
  progress.applyToDom(d);
  progress.applyToDom(d);
  const rows = [...d.querySelectorAll('li')].map((li) => [li.querySelector('.agenda-title')?.innerHTML, li.querySelector('code.agenda-page')?.textContent ?? null]);
  assert.deepEqual(rows, [['Front matter declares <code>finish: atrium</code>', 'once'], ['Plan', 'p.4'], ['Plain words', null]], 'the DOM arm builds the same rows, once');
});

test('an author\'s right-column tag never stops a later DOM pass filling the page numbers (the checker, 2026-11-09)', () => {
  // The runtime re-runs applyToDom on every pass. The row pass marks the author's `once` as the right column; the
  // page pass's own guard must key on a number IT wrote, or a pass that arrives before the slides are numbered
  // would leave "Plan" without its page for good.
  const sec = (cls, extra, body) => `<section class="${cls}" data-lattice-slide ${extra}>${body}</section>`;
  const html = [
    sec('agenda agenda-pages', '', '<ol><li>Intro <code>once</code></li><li>Plan</li></ol>'),
    sec('divider', '', '<h2>Intro</h2>'),
    sec('list', '', ''),
    sec('divider', '', '<h2>Plan</h2>'),
  ].join('');
  const d = new JSDOM(`<body>${html}</body>`).window.document;
  progress.applyToDom(d); // no page numbers stamped yet: fails closed
  for (const [k, s] of [...d.querySelectorAll('section')].entries()) s.setAttribute('data-lattice-pagination', String(k + 1));
  progress.applyToDom(d);
  const rows = [...d.querySelectorAll('section.agenda li')].map((li) => li.querySelector('code.agenda-page')?.textContent ?? null);
  assert.deepEqual(rows, ['once', 'p.4'], 'Intro keeps its tag; Plan gets its page');
});
