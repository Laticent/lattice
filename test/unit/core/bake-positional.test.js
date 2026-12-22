// Export to Marp: a slide picked by its place in the deck lands where it lands in Lattice (lib/core/bake-splits.js
// `bakePositional`, the plan on #4461, S1). marp-core renders each slide inside its own <svg>, so as written every slide
// is the first of its type there, and the bundle leaves hidden slides out. The oracle is marp-core's own HTML and CSS.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { Marp } = require('@marp-team/marp-core');
const { bakePositional, bakeHidden } = require('../../../lib/core/bake-splits.js');

/** The headings of the slides marp-core's rule for `h1 { color: rgb(1, 2, 3) }` reaches. */
function marked(markdown) {
  // The bundle's own engine drops a `_hide: true` slide; here the test drops it the same way before marp-core numbers.
  const shown = markdown.split(/\n---\n/).filter((s, i) => i === 0 || !/<!-- _hide: true -->/.test(s)).join('\n---\n');
  const { html, css } = new Marp({ html: true }).render(shown);
  const doc = new JSDOM(`<body>${html}</body>`).window.document;
  const picked = new Set();
  for (const m of css.matchAll(/([^{}]+)\{[^}]*rgb\(1, ?2, ?3\)[^}]*\}/g)) {
    for (const el of doc.querySelectorAll(m[1].trim())) picked.add(el.closest('section')?.querySelector('h1')?.textContent);
  }
  return [...picked].sort().join(',');
}

const DECK = (style, fm = '') => `---\nmarp: true\n${fm}---\n\n${style}\n\n# A\n\n---\n\n<!-- _hide: true -->\n\n# B\n\n---\n\n# C\n\n---\n\n# D\n`;

test('an in-slide <style> rule picks the slide Lattice picks, with a slide hidden before it', () => {
  const deck = DECK('<style>\nsection:nth-of-type(3) h1 { color: rgb(1, 2, 3) }\n</style>');
  assert.equal(marked(deck), '', 'as written, no slide is the third in its own <svg> (the bug)');
  assert.equal(marked(bakePositional(deck)), 'C');
});

test('first, last, odd and a front-matter `style:` all land as in Lattice', () => {
  const cases = [
    ['section:first-child h1', 'A'],
    ['section:last-of-type h1', 'D'],
    ['section:nth-of-type(odd) h1', 'A,C'],
    ['section:not(:first-child) h1', 'C,D'],
  ];
  for (const [sel, want] of cases) {
    const inSlide = DECK(`<style>\n${sel} { color: rgb(1, 2, 3) }\n</style>`);
    assert.equal(marked(bakePositional(inSlide)), want, `${sel} in a <style>`);
    const inline = DECK('', `style: "${sel} { color: rgb(1, 2, 3) }"\n`);
    assert.equal(marked(bakePositional(inline)), want, `${sel} in style: "…"`);
    const block = DECK('', `style: |\n  ${sel} {\n    color: rgb(1, 2, 3);\n  }\n`);
    assert.equal(marked(bakePositional(block)), want, `${sel} in style: |`);
  }
});

test('a deck with nothing positional is returned as written', () => {
  const deck = DECK('<style>\nsection.dark h1 { color: rgb(1, 2, 3) }\n</style>');
  assert.equal(bakePositional(deck), deck);
});

test('in the bundle\'s own order, after bakeHidden: a hidden slide still counts', () => {
  const deck = `---\nmarp: true\n---\n\n<style>\nsection:nth-of-type(3) h1 { color: rgb(1, 2, 3) }\n</style>\n\n# A\n\n---\n\n<!-- hide -->\n\n# B\n\n---\n\n# C\n\n---\n\n# D\n`;
  assert.equal(marked(bakePositional(bakeHidden(deck))), 'C');
});
