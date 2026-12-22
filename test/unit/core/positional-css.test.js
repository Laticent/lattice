// lib/core/positional-css.mjs: a slide picked by its place in the deck, carried as a class (plan on #4461, S1).
// The oracle is the browser's own answer: in a page that holds every slide side by side (the full deck's HTML, the one
// format that got it right), the rewritten selector over the stamped slides picks exactly what the original picks.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

let k;
test.before(async () => {
  k = await import('../../../lib/core/positional-css.mjs');
});

/** A page of `total` slides (each with a list of 3 items, a pane-like nested section in slide 2), stamped. */
function page(total, predicates) {
  const slides = Array.from({ length: total }, (_, i) => {
    const cls = k.positionClasses(predicates, i + 1, total);
    const inner = i === 1 ? '<section class="pane"><p>pane</p></section>' : '';
    return `<section id="${i + 1}" class="s ${i % 3 === 0 ? 'dark' : ''} ${cls}"><ul><li>a</li><li>b</li><li>c</li></ul>${inner}</section>`;
  });
  return new JSDOM(`<main>${slides.join('')}</main>`).window.document;
}
const ids = (doc, sel) => [...doc.querySelectorAll(sel)].map((e) => e.id || `${e.closest('section[id]')?.id}:${e.tagName.toLowerCase()}`).join(',');

const SAME = [
  'section:nth-of-type(3)',
  'section:nth-child(2n+1)',
  'section:nth-of-type(odd)',
  'section:nth-of-type(even)',
  'section:nth-of-type(-n+3)',
  'section:nth-of-type(3n - 1)',
  'section:nth-last-of-type(2)',
  'section:nth-last-child(-n+2)',
  'section:first-child',
  'section:last-of-type',
  'main > section:first-of-type',
  'section.dark:last-child',
  'section:not(:first-child)',
  'section:is(:nth-of-type(2), :last-child)',
  'section:where(:first-child, .dark)',
  'section:nth-of-type(2) li:nth-child(2)',
  'section:first-child, section:last-child',
  'section li:first-child',
];

test('each rewritten selector picks exactly what the original picks, on decks of 1 to 40 slides', () => {
  for (const sel of SAME) {
    const r = k.rewritePositional(`${sel} { color: red }`);
    assert.deepEqual(r.refused, [], sel);
    const rewritten = r.css.slice(0, r.css.indexOf('{')).trim();
    for (let total = 1; total <= 40; total++) {
      const doc = page(total, r.predicates);
      // The pane's nested section is not a slide: the original counts it as a section too, so compare on slides only.
      const pick = (s) => ids(doc, s).split(',').filter((x) => x && !x.endsWith(':section')).join(',');
      assert.equal(pick(rewritten), pick(sel), `${sel} on ${total} slides → ${rewritten}`);
    }
  }
});

test('a pane is not a slide: its nested section takes no positional class (intended; the original matched it)', () => {
  const r = k.rewritePositional('section:first-of-type { x: 1 }');
  const doc = page(3, r.predicates);
  assert.equal(doc.querySelectorAll('section.pane:first-of-type').length, 1, 'the original picks the pane too');
  assert.equal(doc.querySelectorAll(r.css.slice(0, r.css.indexOf('{'))).length, 1, 'the rewrite picks slide 1 only');
});

test('a rewritten rule no longer depends on its neighbors: one slide alone keeps its classes', () => {
  // The PNG and PDF exports render a slide by itself; the class the full deck earned still matches there.
  const r = k.rewritePositional('section:nth-of-type(3) h1 { color: red }');
  const cls = k.positionClasses(r.predicates, 3, 5);
  const alone = new JSDOM(`<main><section class="${cls}"><h1>x</h1></section></main>`).window.document;
  assert.equal(alone.querySelectorAll(r.css.slice(0, r.css.indexOf('{'))).length, 1);
  assert.equal(alone.querySelectorAll('section:nth-of-type(3) h1').length, 0, 'the original misses it alone (the bug)');
});

test('shapes the rewrite cannot answer exactly are refused, never guessed', () => {
  for (const [sel, why] of [
    ['section + section', /neighbor/],
    ['section:first-child ~ section', /neighbor/],
    ['section:nth-child(2 of .dark)', /match a selector/],
    ['section:has(+ section.dark)', /neighbor/],
  ]) {
    const r = k.rewritePositional(`${sel} { color: red }`);
    assert.equal(r.refused.length, 1, sel);
    assert.match(r.refused[0].why, why, sel);
    assert.equal(r.css, `${sel} { color: red }`, `${sel} stays as written`);
  }
});

test('comments, strings, @media, keyframes and rules about things inside a slide are left as written', () => {
  const css = '/* section:first-child */ a::after { content: "section:last-child" }\n@keyframes k { from { opacity: 0 } }\nsection li:nth-child(2) { x: 1 }';
  assert.equal(k.rewritePositional(css).css, css);
  const media = k.rewritePositional('@media print { section:last-child { x: 1 } }');
  assert.equal(media.css, `@media print { section.${k.predicateClass([true, 0, 1])} { x: 1 } }`);
});

test('the rewrite is idempotent, and a sheet with nothing positional is returned as is', () => {
  const once = k.rewritePositional('section:nth-of-type(2n+1), section:not(:last-child) { x: 1 }');
  assert.equal(k.rewritePositional(once.css).css, once.css);
  assert.deepEqual(k.rewritePositional(once.css).predicates, []);
  const plain = 'section.dark h1 { color: var(--accent) }';
  assert.equal(k.rewritePositional(plain).css, plain);
});

test('class names are read from the rule, so two routes that never meet name the same class', () => {
  assert.equal(k.predicateClass([false, 2, 1]), 'lattice-pos-n2p1');
  assert.equal(k.predicateClass([true, 0, 1]), 'lattice-pos-l0p1');
  assert.equal(k.predicateClass([false, -1, 3]), 'lattice-pos-nm1p3');
  assert.equal(k.predicateClass([false, 3, -1]), 'lattice-pos-n3m1');
  assert.deepEqual(k.readAnB('odd'), [2, 1]);
  assert.deepEqual(k.readAnB(' -n + 3 '), [-1, 3]);
  assert.equal(k.readAnB('2n+1 of .x'), null);
});
