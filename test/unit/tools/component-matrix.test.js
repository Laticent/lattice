/**
 * The component matrix (tools/conformance-render.js `--settings`, `--plan`, `--profiles`, `--capacity`,
 * `--seam`) and its setting classes (tools/lib/matrix-settings.js): the pure parts. The render
 * evidence is in the PR body; these pin the judgments the renders are read through.
 * engineering/decisions/2026-11-29-check-the-seam.md §6 C1–C2.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cr = require('../../../tools/conformance-render.js');
const ms = require('../../../tools/lib/matrix-settings.js');
const { FENCE } = require('../../../tools/lib/fence.js');

const box = (d, p, t, x, y, w, h) => ({ d, p, t, x, y, w, h });
const cell = (boxes, extra = {}) => ({ pages: 1, clipped: false, w: 1280, h: 720, boxes, ...extra });
// A heading over a list, both top-left in the content block.
const ref = cell([box(0, -1, 'DIV', 64, 92, 1152, 524), box(1, 0, 'H2', 64, 92, 600, 45), box(1, 0, 'UL', 64, 160, 600, 200)]);

test('identical geometry is the same; a sub-half-pixel wobble is too', () => {
  assert.equal(cr.compareGeometry(ref, ref).verdict, 'same');
  const wobble = cell(ref.boxes.map((b) => ({ ...b, x: b.x + 0.5 })));
  assert.equal(cr.compareGeometry(ref, wobble).verdict, 'same');
});

test('a taller heading that pushes the list down grows; it does not move a slot', () => {
  const got = cell([box(0, -1, 'DIV', 64, 92, 1152, 524), box(1, 0, 'H2', 64, 92, 600, 90), box(1, 0, 'UL', 64, 205, 600, 200)]);
  assert.equal(cr.compareGeometry(ref, got).verdict, 'grows');
});

test('the block moved down with nothing above it growing: a slot move (align: middle)', () => {
  const got = cell([box(0, -1, 'DIV', 64, 92, 1152, 524), box(1, 0, 'H2', 64, 240, 600, 45), box(1, 0, 'UL', 64, 308, 600, 200)]);
  const v = cr.compareGeometry(ref, got);
  assert.equal(v.verdict, 'moves');
  assert.match(v.why, /vertical anchor/);
});

test('the block moved right with the same width: a slot move (align: right)', () => {
  const got = cell([box(0, -1, 'DIV', 64, 92, 1152, 524), box(1, 0, 'H2', 616, 92, 600, 45), box(1, 0, 'UL', 616, 160, 600, 200)]);
  assert.equal(cr.compareGeometry(ref, got).verdict, 'moves');
});

test('a grid of cards centered as one group grows in place: each card keeps its place in the group', () => {
  const ul = () => box(1, 0, 'UL', 64, 178, 1152, 438);
  const g = (y, h) => cell([box(0, -1, 'DIV', 64, 178, 1152, 438), ul(), box(2, 1, 'LI', 64, y, 564, h), box(2, 1, 'LI', 652, y, 564, h), box(2, 1, 'LI', 64, y + h + 24, 564, h), box(2, 1, 'LI', 652, y + h + 24, 564, h)]);
  // Reference rows 108.5 tall centered in a 438 box; grown rows 192.5 tall, still centered.
  assert.equal(cr.compareGeometry(g(276.5, 108.5), g(178 + (438 - 2 * 192.5 - 24) / 2, 192.5)).verdict, 'grows');
});

test('two cards side by side that stack: a reflow is a move', () => {
  const g = (second) => cell([box(0, -1, 'UL', 64, 178, 1152, 438), box(1, 0, 'LI', 64, 178, 564, 100), second]);
  assert.equal(cr.compareGeometry(g(box(1, 0, 'LI', 652, 178, 564, 100)), g(box(1, 0, 'LI', 64, 302, 564, 100))).verdict, 'moves');
});

test('a padding written in type units may grow with the type, but not past its scale', () => {
  const inset = (top) => cell([box(0, -1, 'DIV', 64, 92, 1152, 524), box(1, 0, 'P', 64, 92 + top, 600, 40)]);
  assert.equal(cr.compareGeometry(inset(24), inset(36)).verdict, 'grows');
  assert.equal(cr.compareGeometry(inset(24), inset(120)).verdict, 'moves');
});

test('content spilling out of its box overflows; it is not called a move', () => {
  const got = cell([box(0, -1, 'DIV', 64, 92, 1152, 524), box(1, 0, 'H2', 64, 92, 600, 45), box(1, 0, 'UL', 64, 160, 600, 500)]);
  assert.equal(cr.compareGeometry(ref, got).verdict, 'overflows');
  assert.equal(cr.compareGeometry(ref, { ...ref, clipped: true }).verdict, 'overflows');
});

test('a page count change is a move', () => {
  assert.match(cr.compareGeometry(ref, { ...ref, pages: 2 }).why, /pages 1 → 2/);
});

test('a value holds its class only when its renders do what the class says', () => {
  const v = (...vs) => vs.map((verdict) => ({ verdict }));
  assert.equal(cr.judgeValue('legibility', v('same', 'same')).holds, true);
  assert.equal(cr.judgeValue('legibility', v('same', 'grows')).holds, false);
  assert.equal(cr.judgeValue('non-visual', v('overflows')).holds, false);
  assert.equal(cr.judgeValue('adds-room', v('grows', 'overflows', 'same')).holds, true);
  assert.equal(cr.judgeValue('adds-room', v('grows', 'moves')).holds, false);
  assert.equal(cr.judgeValue('slot-moving', v('moves')).holds, true);
});

test('every register value has a class, and no class row outlives its register', () => {
  const { rows, unclassified, stale } = ms.classifyAll();
  assert.deepEqual(unclassified, [], 'a new register needs a row in tools/lib/matrix-settings.js');
  assert.deepEqual(stale, []);
  assert.ok(rows.length > 300, `${rows.length} values`);
  for (const r of rows) assert.ok(r.class, `${r.key}=${r.value}`);
});

test('max-room puts every adds-room register at its worst, and the movers run on both bases', () => {
  const room = ms.maxRoom();
  assert.equal(room.venue, 'hall');
  assert.equal(room['card-tag'], 'large band');
  const ids = ms.profiles().map((p) => p.id);
  assert.deepEqual(ids.slice(0, 3), ['reference', 'reference-a11y', 'max-room']);
  assert.ok(ids.includes('reference+align=middle') && ids.includes('max-room+align=middle'));
  // A mover max-room already carries is max-room itself, not a second profile.
  assert.ok(ids.includes('reference+card-tag=band') && !ids.includes('max-room+card-tag=band'));
  assert.equal(new Set(ids).size, ids.length);
});

test('the plan prunes each profile to the components its probe reached', () => {
  const reach = { reach: Object.fromEntries(['wide', 'square', 'tall', 'strip'].map((f) => [f, { 'max-room': ['list'], 'reference+theme=a11y-base': [], 'reference+align=middle': ['cards-grid'] }])) };
  const plan = cr.planMatrix(reach, { only: ['list', 'cards-grid', 'kpi'] });
  const at = (p) => plan.buckets.find((b) => b.profile === p && b.family === 'wide');
  assert.equal(at('reference').components, null, 'the reference runs every cell');
  assert.deepEqual(at('max-room').components, ['list']);
  assert.equal(at('reference-a11y'), undefined, 'a profile that reaches nothing has no deck');
  assert.deepEqual(at('reference+align=middle').components, ['cards-grid']);
  assert.deepEqual(at('max-room+align=middle').components, ['cards-grid', 'list'], 'a mover on max-room: its reach joined with max-room\'s');
  assert.ok(plan.totals.pruned < plan.totals.unpruned);
});

test('a sample\'s items repeat to any count, and an ordered list is renumbered', () => {
  const body = '## Title.\n\n1. Rows\n   - Label.\n   - _meta_\n2. Looks\n   - Body.\n\nTail.';
  const shape = cr.sampleItems(body);
  assert.equal(shape.items.length, 2);
  const five = cr.withItems(shape, 5);
  assert.equal((five.match(/^\d+\. /gm) || []).length, 5);
  assert.match(five, /^5\. Rows$/m);
  assert.match(five, /Tail\.$/);
  const table = cr.sampleItems('## T.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
  assert.equal(table.kind, 'table');
  assert.equal((cr.withItems(table, 5).match(/^\| \d/gm) || []).length, 5);
  assert.equal(cr.sampleItems('## Just a heading.\n\nA paragraph.'), null);
});

test('the matrix\'s records are fenced', () => {
  for (const p of ['tools/lib/matrix-settings.js', 'test/conformance/matrix-reach.json']) {
    assert.ok(FENCE.some(([re]) => re.test(p)), p);
  }
});

test('a seam row inside @supports keeps its selector, without the condition', () => {
  assert.equal(cr.seamSelector('@supports (color: color(from red xyz calc(1 * (2)))) section.x :where(.y)'), 'section.x :where(.y)');
  assert.equal(cr.seamSelector('section.a > p'), 'section.a > p');
});
