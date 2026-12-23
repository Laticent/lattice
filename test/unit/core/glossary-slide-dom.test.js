/**
 * Unit: the glossary slide's DOM mirror (lib/core/glossary-slide.js) and its
 * parity with the markdown-it token path.
 *
 * The generated Glossary slide is authored as a nested list and RENDERS as a
 * two-column table plus an `A – N` range pill. Both transforms were engine-only,
 * so an Export-to-Marp bundle showed the glossary as a bare bullet list — after
 * a separate bug had removed the slide from the export entirely (#1256).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const kernel = require('../../../lib/core/glossary-slide');
const latticeEngine = require('../../../lib/engine');
const { GLOSSARY_TABLE_CLASS } = require('../../../lib/core/glossary-table-class');

const LIST = '<ul>'
  + '<li>ARR<ul><li>Revenue a business can reliably expect to recur every year.</li></ul></li>'
  + '<li>NDR<ul><li>The share of last year\'s revenue kept and expanded.</li></ul></li>'
  + '</ul>';
const dom = (inner, cls = 'glossary') =>
  new JSDOM(`<article><section class="${cls}"><h2>Glossary</h2>${inner}</section></article>`).window.document;

describe('glossary slide — applyToDom', () => {
  test('converts the nested list into the two-column table', () => {
    const doc = dom(LIST);
    kernel.applyToDom(doc);
    const section = doc.querySelector('section.glossary');
    assert.ok(!section.querySelector('ul'), 'the source list is gone');
    assert.deepEqual(
      [...section.querySelectorAll('thead th')].map((th) => th.textContent),
      ['Term', 'Definition'],
    );
    const rows = [...section.querySelectorAll('tbody tr')];
    assert.equal(rows.length, 2);
    assert.equal(rows[0].children[0].innerHTML, '<span class="lat-label">ARR</span>');
    assert.match(rows[0].children[1].textContent, /^Revenue a business/);
  });

  test('appends the A – N range pill to the heading', () => {
    const doc = dom(LIST);
    kernel.applyToDom(doc);
    const pill = doc.querySelector('h2 [data-glossary-range]');
    assert.ok(pill, 'the heading gained a range pill');
    assert.equal(pill.textContent, 'A – N');
    assert.match(doc.querySelector('h2').textContent, /Glossary A – N$/);
  });

  test('a single-letter range collapses to one character', () => {
    const doc = dom('<ul><li>ARR<ul><li>d1</li></ul></li><li>ACV<ul><li>d2</li></ul></li></ul>');
    kernel.applyToDom(doc);
    assert.equal(doc.querySelector('[data-glossary-range]').textContent, 'A');
  });

  test('unwraps the <p> markdown-it adds to a loose list item', () => {
    const doc = dom('<ul><li><p>ARR</p><ul><li><p>Recurring revenue.</p></li></ul></li></ul>');
    kernel.applyToDom(doc);
    const cells = doc.querySelectorAll('tbody tr td');
    assert.equal(cells[0].innerHTML, '<span class="lat-label">ARR</span>');
    assert.equal(cells[1].innerHTML, 'Recurring revenue.');
  });

  test('unwraps a whitespace-padded <p> (the bounded, regex-free path)', () => {
    const doc = dom('<ul><li>\n  <p>ARR</p>\n  <ul><li>  <p>Recurring revenue.</p>  </li></ul></li></ul>');
    kernel.applyToDom(doc);
    const cells = doc.querySelectorAll('tbody tr td');
    assert.equal(cells[0].innerHTML, '<span class="lat-label">ARR</span>');
    assert.equal(cells[1].innerHTML, 'Recurring revenue.');
  });

  test('an already-bold term is emphasis inside the label, never the label itself (W3)', () => {
    const doc = dom('<ul><li><strong>ARR</strong> run-rate<ul><li>d</li></ul></li></ul>');
    kernel.applyToDom(doc);
    assert.equal(doc.querySelector('tbody td').innerHTML, '<span class="lat-label"><strong>ARR</strong> run-rate</span>');
  });

  test('is idempotent — table not rebuilt, pill not re-stamped', () => {
    const doc = dom(LIST);
    kernel.applyToDom(doc);
    const once = doc.querySelector('section.glossary').innerHTML;
    kernel.applyToDom(doc);
    kernel.applyToDom(doc);
    assert.equal(doc.querySelector('section.glossary').innerHTML, once);
    assert.equal(doc.querySelectorAll('[data-glossary-range]').length, 1);
  });

  // The cells are built by MOVING the author's nodes, never by serializing them
  // back through innerHTML — so text that merely looks like markup stays text,
  // and real inline markup survives byte-exact rather than being re-parsed.
  test('markup-looking prose stays text; real inline markup survives as nodes', () => {
    const doc = dom(
      '<ul><li>ARR<ul><li>Revenue &lt;script&gt;alert(1)&lt;/script&gt; recurring.</li></ul></li>'
      + '<li>NDR<ul><li>Kept and <code>expanded</code>.</li></ul></li></ul>',
    );
    kernel.applyToDom(doc);
    const cells = [...doc.querySelectorAll('tbody tr td:nth-child(2)')];
    assert.equal(cells[0].textContent, 'Revenue <script>alert(1)</script> recurring.');
    assert.equal(doc.querySelectorAll('script').length, 0, 'no <script> element was created');
    // …while genuine authored markup is still a real element.
    assert.equal(cells[1].querySelector('code').textContent, 'expanded');
  });

  // An unrelated table on the slide used to defeat BOTH halves: the "already
  // converted?" guard asked whether the section held ANY table, and the pill read
  // its first column. A glossary slide with a source note came out of a Marp
  // render as a bare list with a pill reading the note's first cell.
  test('an unrelated table neither blocks the conversion nor feeds the pill', () => {
    const doc = dom(
      LIST
      + '<table><thead><tr><th>Source</th><th>Note</th></tr></thead>'
      + '<tbody><tr><td>X team</td><td>Q3</td></tr></tbody></table>',
    );
    kernel.applyToDom(doc);
    const section = doc.querySelector('section.glossary');
    assert.ok(!section.querySelector('ul'), 'the term list was still converted');
    assert.equal(section.querySelectorAll('table').length, 2, "the author's table survives");
    assert.equal(doc.querySelector('[data-glossary-range]').textContent, 'A – N');
  });

  test('every top-level list is converted, and the pill reads the last table', () => {
    const doc = dom(
      '<ul><li>ARR<ul><li>Revenue.</li></ul></li></ul>'
      + '<h3>Finance</h3>'
      + '<ul><li>Zeta<ul><li>Last one.</li></ul></li></ul>',
    );
    kernel.applyToDom(doc);
    const section = doc.querySelector('section.glossary');
    assert.equal(section.querySelectorAll('table').length, 2);
    assert.ok(!section.querySelector('ul'), 'neither list was left behind');
    assert.equal(doc.querySelector('[data-glossary-range]').textContent, 'Z');
  });

  test('leaves a non-glossary section alone', () => {
    const doc = dom(LIST, 'content');
    assert.doesNotThrow(() => kernel.applyToDom(doc));
    assert.ok(doc.querySelector('section.content ul'), 'the list survives untouched');
    assert.equal(doc.querySelector('[data-glossary-range]'), null);
  });

  test('survives a null / non-DOM root, and a slide with no list', () => {
    assert.doesNotThrow(() => kernel.applyToDom(null));
    assert.doesNotThrow(() => kernel.applyToDom({}));
    const doc = dom('<p>Nothing to define.</p>');
    assert.doesNotThrow(() => kernel.applyToDom(doc));
    assert.equal(doc.querySelector('[data-glossary-range]'), null);
  });
});

describe('glossary slide — the two render paths agree', () => {
  test("the DOM mirror reproduces the engine's table and pill", () => {
    const deck = [
      '---', 'marp: true', 'palette: indaco', '---', '',
      '<!-- @meta{layout=glossary} -->', '',
      '## Glossary', '',
      '- ARR', "  - Revenue a business can reliably expect to recur every year.",
      '- NDR', "  - The share of last year's revenue kept and expanded.", '',
    ].join('\n');
    const engineHtml = latticeEngine.createEngine().render(deck).html;

    const doc = dom(LIST);
    kernel.applyToDom(doc);
    const section = doc.querySelector('section.glossary');

    // Same row content, same term markup, same pill text.
    const engineRows = [...engineHtml.matchAll(/<tr><td>([\s\S]*?)<\/td><td>([\s\S]*?)<\/td><\/tr>/g)]
      .map((m) => [m[1], m[2]]);
    const domRows = [...section.querySelectorAll('tbody tr')]
      .map((tr) => [tr.children[0].innerHTML, tr.children[1].innerHTML]);
    assert.deepEqual(domRows, engineRows);

    const enginePill = engineHtml.match(/<span class="lat-pill" data-glossary-range="true" data-shape="pill">([^<]*)<\/span>/);
    assert.ok(enginePill, 'the engine emitted a range pill');
    assert.equal(section.querySelector('[data-glossary-range]').textContent, enginePill[1]);
  });

  // The two divergences the descendant-table guard closed, each pinned against a
  // REAL engine render rather than against what the mirror is assumed to do.
  const enginePillFor = (body) => {
    const deck = [
      '---', 'marp: true', 'palette: indaco', '---', '',
      '<!-- @meta{layout=glossary} -->', '', '## Glossary', '', body, '',
    ].join('\n');
    const html = latticeEngine.createEngine().render(deck).html;
    const pill = html.match(/<span class="lat-pill" data-glossary-range="true" data-shape="pill">([^<]*)<\/span>/);
    return { pill: pill?.[1], tables: (html.match(/<table[ >]/g) || []).length };
  };

  test('an unrelated table on the slide: both paths still read the term table', () => {
    const engine = enginePillFor(
      ['- ARR', '  - Revenue.', '- NDR', '  - Kept.', '', '| Source | Note |', '|---|---|', '| X team | Q3 |'].join('\n'),
    );
    const doc = dom(
      LIST
      + '<table><thead><tr><th>Source</th><th>Note</th></tr></thead>'
      + '<tbody><tr><td>X team</td><td>Q3</td></tr></tbody></table>',
    );
    kernel.applyToDom(doc);
    assert.equal(engine.pill, 'A – N', 'sanity: the engine reads the generated table');
    assert.equal(doc.querySelector('[data-glossary-range]').textContent, engine.pill);
    assert.equal(doc.querySelectorAll('table').length, engine.tables);
  });

  // The shape the markdown-pipe test above CANNOT catch: markdown-it emits a pipe
  // table as `table_open` tokens, which the token path's range rule skipped anyway.
  // A RAW HTML table arrives as an `html_block` — which that rule used to accept,
  // so narrowing only the DOM mirror to a `Term` header traded one disagreement for
  // another (engine `Z`, mirror `A – N`). Both now select the marker class.
  test('a RAW HTML table on the slide feeds neither path\'s pill', () => {
    const rawTable = '<table><thead><tr><th>Zone</th><th>Note</th></tr></thead>'
      + '<tbody><tr><td>Zulu</td><td>n/a</td></tr></tbody></table>';
    const engine = enginePillFor(['- ARR', '  - Revenue.', '- NDR', '  - Kept.', '', rawTable].join('\n'));
    const doc = dom(LIST + rawTable);
    kernel.applyToDom(doc);
    assert.equal(engine.pill, 'A – N', "the engine ignores the author's raw table");
    assert.equal(doc.querySelector('[data-glossary-range]').textContent, engine.pill);
    assert.equal(doc.querySelectorAll(`table.${GLOSSARY_TABLE_CLASS}`).length, 1, 'one generated table');
    assert.equal(doc.querySelectorAll('table').length, 2, "the author's table survives");
  });

  test('two term lists: both paths convert both and read the last', () => {
    const engine = enginePillFor(['- ARR', '  - Revenue.', '', '### Finance', '', '- Zeta', '  - Last one.'].join('\n'));
    const doc = dom(
      '<ul><li>ARR<ul><li>Revenue.</li></ul></li></ul><h3>Finance</h3>'
      + '<ul><li>Zeta<ul><li>Last one.</li></ul></li></ul>',
    );
    kernel.applyToDom(doc);
    assert.equal(engine.pill, 'Z', 'sanity: the engine reads the LAST generated table');
    assert.equal(doc.querySelector('[data-glossary-range]').textContent, engine.pill);
    assert.equal(doc.querySelectorAll('table').length, engine.tables);
  });
});
