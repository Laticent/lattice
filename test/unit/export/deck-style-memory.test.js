// `deckStyleCss` remembers its last eight answers. Each once held the deck's front matter as a slice, and the rendered
// html, so eight versions of a deck and its photos stayed in memory while an author typed (163 MB on eight phone photos,
// issue #4687). Counted in copies of the deck still reachable after a forced collection, never timed (HARD RULE #32).

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const v8 = require('node:v8');
const vm = require('node:vm');
const { deckStyleCss } = require('../../../lib/export/author-css.js');

v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc');
const live = () => {
  gc();
  gc();
  return process.memoryUsage().heapUsed;
};

const MB = 1024 * 1024;
/** A heap string of its own. (`Buffer#toString` would put a large one outside the heap this test counts.) */
const flat = (s) => ` ${s}`.slice(1);
const front = (n) => `---\npalette: indaco\nstyle: |\n  h1 { color: rgb(${n}, 30, 30); }\n---\n\n`;
/** One version of a deck that carries a 2 MB photo in its text, flat, as an editor hands it over. */
const version = (n) => flat(`${front(n)}# Slide ${n}\n\n![](data:image/jpeg;base64,${'A'.repeat(2 * MB)})\n`);

/** How many whole decks stay reachable after `n` asks, none of them held by the caller. One may be: the engine keeps the
 *  last text a regular expression read. */
function copiesAfter(n, ask) {
  // Eight small answers first, so nothing an earlier test left in the memory is counted, or let go, here.
  for (let k = 0; k < 8; k++) deckStyleCss(front(100 + k), '<section></section>');
  const base = live();
  for (let k = 0; k < n; k++) ask(k);
  return (live() - base) / (2 * MB);
}

describe('deckStyleCss keeps no old version of the deck alive', () => {
  it('not through the front matter it remembers', () => {
    const copies = copiesAfter(8, (k) => deckStyleCss(version(k), '<section><h1>One</h1></section>'));
    assert.ok(copies < 2, `${copies.toFixed(1)} whole decks still reachable after 8 versions`);
  });

  it('not through the rendered html', () => {
    const html = (k) => flat(`<section><h1>${k}</h1><img src="data:image/jpeg;base64,${'B'.repeat(2 * MB)}"></section>`);
    const copies = copiesAfter(8, (k) => deckStyleCss(front(k), html(k)));
    assert.ok(copies < 2, `${copies.toFixed(1)} rendered decks still reachable after 8 versions`);
  });

  it('and an answer still follows the panes: a new pane layout is not answered from memory', () => {
    const md = '---\nstyle: |\n  section.kpi h2 { color: red; }\n---\n\n# One\n';
    const pane = (cls) => `<section><fey-pane class="${cls}"><h2>x</h2></fey-pane></section>`;
    const kpi = deckStyleCss(md, pane('kpi'));
    const none = deckStyleCss(md, '<section><h2>x</h2></section>');
    assert.notEqual(kpi, none);
    assert.equal(deckStyleCss(md, pane('kpi')), kpi);
    assert.notEqual(deckStyleCss(md, pane('quote')), kpi);
  });

  it("and it follows which of a pane's classes is its layout, not only which classes the deck uses", () => {
    const md = '---\nstyle: |\n  section.my-card li { color: red; }\n---\n\n# One\n';
    const pane = (cls) => `<section><fey-pane class="${cls}"><ul><li>x</li></ul></fey-pane></section>`;
    const first = deckStyleCss(md, pane('my-card form'));
    assert.notEqual(deckStyleCss(md, pane('form my-card')), first);
    assert.equal(deckStyleCss(md, pane('my-card form')), first);
  });
});
