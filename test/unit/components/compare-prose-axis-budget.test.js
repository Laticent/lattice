/**
 * Unit: `axis-budget` — a `compare-prose axis` slide holds a lede, two numeral-led cards and
 * nothing below them, each within its word budget.
 *
 * The hall numbers are a measurement (lib/authoring/lint-core.js AXIS_HALL_BODY, 2026-12-07, wide
 * 16:9); these tests pin how the rule READS a slide: which paragraph is the lede, what is a card
 * title and body, and when the hall budget applies.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const { lintText } = require(path.join(ROOT, 'lib/authoring/lint.js'));

const w = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const deck = ({ fm = [], meta = 'layout=compare-prose, class=axis', eyebrow = false, lede = w(12), titles = ['Own the verb', 'Widen the reach'], bodies = [w(12), w(12)], note = null }) => [
  '---', 'palette: indaco', ...fm, '---', '',
  `<!-- @meta{${meta}} -->`, '',
  ...(eyebrow ? ['`Data kit · two philosophies`', ''] : []),
  '## The second axis.', '',
  ...(lede ? [lede, ''] : []),
  ...titles.flatMap((t, i) => [`${i + 1}. ${t}`, `   - ${bodies[i]}`]), '',
  ...(note ? [note, ''] : []),
].join('\n');
const found = (opts) => lintText(deck(opts)).filter((f) => f.rule === 'axis-budget');

test('axis-budget: a slide within its slots is clean', () => {
  assert.deepEqual(found({}), []);
  assert.deepEqual(found({ lede: w(24), bodies: [w(24), w(24)] }), [], 'the reading bar is inclusive');
  assert.deepEqual(found({ eyebrow: true }), [], 'a code-span eyebrow is not the lede');
  assert.deepEqual(found({ meta: 'layout=compare-prose, class=axis, footer=The second axis · compare-prose axis' }), [],
    'a record kept for its footer is not the lede');
  assert.deepEqual(found({ meta: 'layout=compare-prose', note: '*A closing line.*' }), [], 'only the axis variant');
});

test('axis-budget: a lazily wrapped body line is the body, not a paragraph below', () => {
  const src = deck({ bodies: [`${w(6)}\ncontinues lazily here.`, w(6)] });
  assert.deepEqual(lintText(src).filter((f) => f.rule === 'axis-budget'), []);
});

test('axis-budget: the pair is exactly two cards', () => {
  const f = found({ titles: ['One', 'Two', 'Three'], bodies: [w(6), w(6), w(6)] });
  assert.equal(f.length, 1);
  assert.match(f[0].message, /exactly two facets; this one lists 3/);
});

test('axis-budget: a paragraph under the cards is a finding', () => {
  const f = found({ note: '*Most engineers stall on making it travel.*' });
  assert.equal(f.length, 1);
  assert.match(f[0].message, /no paragraph below/);
  assert.match(f[0].fix, /lede/);
});

test('axis-budget: the lede, a title and a body each have a reading bar', () => {
  assert.match(found({ lede: w(25) })[0].message, /lede runs 25 words/);
  assert.match(found({ titles: ['Own the whole verb now', 'Widen'] })[0].message, /runs 5 words/);
  const body = found({ bodies: [w(25), w(12)] });
  assert.equal(body.length, 1);
  assert.match(body[0].message, /"Own the verb" carries 25 words/);
});

test('axis-budget: at hall on a wide deck the body budget follows the lede', () => {
  const hall = ['venue: hall'];
  assert.deepEqual(found({ fm: hall, lede: w(16), bodies: [w(18), w(18)] }), [], 'a short lede leaves 18 words');
  assert.equal(found({ fm: hall, lede: w(16), bodies: [w(19), w(18)] }).length, 1);
  assert.deepEqual(found({ fm: hall, lede: w(17), bodies: [w(12), w(12)] }), [], 'a longer lede leaves 12');
  const over = found({ fm: hall, lede: w(17), bodies: [w(13), w(12)] });
  assert.equal(over.length, 1);
  assert.match(over[0].message, /At hall .* holds 12/);
  assert.match(over[0].fix, /Cut the lede to 16 words/);
  assert.deepEqual(found({ fm: ['venue: conference'], lede: w(24), bodies: [w(24), w(24)] }), [], 'conference holds the reading bar');
  assert.deepEqual(found({ fm: [...hall, 'size: portrait'], bodies: [w(20), w(20)] }), [], 'only the wide stage is measured');
  const stacked = found({ fm: hall, meta: 'layout=compare-prose, class=axis vertical', lede: w(6), bodies: [w(6), w(6)] });
  assert.equal(stacked.length, 1);
  assert.match(stacked[0].fix, /Drop `vertical`/);
  assert.deepEqual(found({ meta: 'layout=compare-prose, class=axis vertical' }), [], 'a stacked pair at laptop is in budget');
});
