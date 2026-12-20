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
  // Rows grow unevenly (the first row's cards gain more than the second's), so neither the card's own
  // lead, trail nor center against the list holds; only the group's center does.
  const g = (y0, h1, h2) => cell([box(0, -1, 'DIV', 64, 100, 1152, 500), box(1, 0, 'UL', 64, 100, 1152, 500),
    box(2, 1, 'LI', 64, y0, 564, h1), box(2, 1, 'LI', 652, y0, 564, h1), box(2, 1, 'LI', 64, y0 + h1 + 20, 564, h2), box(2, 1, 'LI', 652, y0 + h1 + 20, 564, h2)]);
  const ref = g(350 - (100 + 20 + 100) / 2, 100, 100);
  const got = g(350 - (200 + 20 + 120) / 2, 200, 120);
  assert.equal(cr.compareGeometry(ref, got).verdict, 'grows');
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
  const reach = { inputs: cr.matrixInputsDigest(), reach: Object.fromEntries(['wide', 'square', 'tall', 'strip'].map((f) => [f, { 'max-room': ['list'], 'reference+palette=a11y-base': [], 'reference+align=middle': ['cards-grid'], 'max-room+align=middle': ['kpi'] }])) };
  const plan = cr.planMatrix(reach, { only: ['list', 'cards-grid', 'kpi'] });
  const at = (p) => plan.buckets.find((b) => b.profile === p && b.family === 'wide');
  assert.equal(at('reference').components, null, 'the reference runs every cell');
  assert.deepEqual(at('max-room').components, ['list']);
  assert.equal(at('reference-a11y'), undefined, 'a profile that reaches nothing has no deck');
  assert.deepEqual(at('reference+align=middle').components, ['cards-grid']);
  assert.deepEqual(at('max-room+align=middle').components, ['kpi'], 'a mover on max-room: its reach measured against max-room');
  const blind = cr.planMatrix({ ...reach, reach: Object.fromEntries(Object.entries(reach.reach).map(([f, r]) => [f, { ...r, 'max-room+align=middle': undefined }])) }, { only: ['list', 'cards-grid', 'kpi'] });
  assert.equal(blind.buckets.find((b) => b.profile === 'max-room+align=middle' && b.family === 'wide').components, null, 'no max-room reach recorded: the profile runs unpruned');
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

test('a reach the probe never recorded runs unpruned; a stale record prunes nothing', () => {
  const only = ['list', 'cards-grid'];
  const partial = { inputs: cr.matrixInputsDigest(), reach: { wide: { 'max-room': null, 'reference+palette=a11y-base': ['list'] } } };
  const plan = cr.planMatrix(partial, { only });
  const at = (p, f = 'wide') => plan.buckets.find((b) => b.profile === p && b.family === f);
  assert.equal(at('max-room').components, null, 'a crashed max-room base (null) is unpruned, not empty');
  assert.equal(at('reference+align=middle').components, null, 'a mover with no recorded reach is unpruned');
  assert.deepEqual(at('reference-a11y').components, ['list']);
  assert.ok(plan.unprunedProfiles.includes('max-room@wide'));
  const stale = cr.planMatrix({ ...partial, inputs: 'not-these-inputs' }, { only });
  assert.equal(stale.stale, true);
  assert.equal(stale.buckets.find((b) => b.profile === 'reference-a11y' && b.family === 'wide').components, null);
});

test('a loss lint announced is flagged; a loss it did not announce, or only called crowded, fails', () => {
  assert.deepEqual(cr.judgeCell({ block: [], flag: [], lint: [] }), { block: [], flag: [], verdict: 'pass' });
  const silent = cr.judgeCell({ block: ['clipped'], flag: [], lint: [] });
  assert.equal(silent.verdict, 'fail');
  assert.ok(silent.block.includes('silent-clip'));
  const announced = cr.judgeCell({ block: ['clipped', 'escaped'], flag: [], lint: ['venue-prose'] });
  assert.equal(announced.verdict, 'flag');
  assert.deepEqual(announced.flag, ['announced-clip']);
  // A crowded slide "still renders whole" by lint's own word: a clip beside it is silent.
  assert.equal(cr.judgeCell({ block: ['clipped'], flag: [], lint: ['capacity-crowd'] }).verdict, 'fail');
  // A crash or the type floor is never excused by lint.
  assert.equal(cr.judgeCell({ block: ['type-floor', 'clipped'], flag: [], lint: ['capacity-overflow'] }).verdict, 'fail');
});

test('the clip-announcing rules are lint rules that exist', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../lib/authoring/lint-core.js'), 'utf8');
  for (const r of cr.CLIP_RULES) assert.ok(src.includes(`'${r}'`), r);
  for (const crowded of ['capacity-crowd', 'pane-crowd', 'pill-shape-crowded']) assert.ok(!cr.CLIP_RULES.has(crowded), crowded);
});

test('every profile\'s front matter lints clean: no value is dropped as unknown or as a second word on one axis', () => {
  const { lintText } = require('../../../lib/authoring/lint.js');
  for (const p of ms.profiles()) {
    const src = `---\n${Object.entries(p.fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n## A slide\n`;
    const bad = lintText(src).filter((f) => /^unknown-/.test(f.rule));
    assert.deepEqual(bad.map((f) => f.message), [], p.id);
  }
});

test('a render uses the profile\'s theme, never a fixed palette', () => {
  const deck = cr.buildCellDeck([{ cls: 'list', body: '## A.\n\n- one' }], { palette: 'a11y-base' }, '16:9');
  assert.equal(cr.deckTheme(deck), 'a11y-base');
  assert.equal(cr.deckTheme(cr.buildCellDeck([{ cls: 'list', body: '## A.' }], {}, '16:9')), 'indaco');
});

test('an engine before the fit report: a cut inside the running footer alone is not a body cut', () => {
  // The kernel's probe and walk are passed as source, as the runner passes the engine's own. Here
  // each section carries its verdict: p1 runs past the frame (the OVERFLOW line's, not this list's),
  // p2 loses body copy, p3 loses only its `_footer:` text, p4 clips nothing, and p5's cut comes from
  // a kernel too old to classify chrome (no `chromeOnly`), so it counts.
  const sections = [
    { over: true, clipSuspect: true, cut: true, chromeOnly: false },
    { over: false, clipSuspect: true, cut: true, chromeOnly: false },
    { over: false, clipSuspect: true, cut: true, chromeOnly: true },
    { over: false, clipSuspect: false, cut: false, chromeOnly: false },
    { over: false, clipSuspect: true, cut: true },
  ];
  globalThis.document = { sections };
  try {
    const cuts = cr.BODY_CUTS_PAGE({
      probeSrc: '(s) => ({ over: s.over, clipSuspect: s.clipSuspect })',
      ccSrc: '(s) => ({ cut: s.cut, chromeOnly: s.chromeOnly })',
      slidesSrc: '(doc) => doc.sections',
      clipSel: '', ignoreSel: '', bearerSel: '', tol: 12,
    });
    // The old engine's CONTENT CLIPPED line names pages 2, 3 and 5; page 3 is the footer cut that
    // failed #3131's pre-fix cells for the wrong reason.
    assert.deepEqual(cuts, [2, 5]);
  } finally { delete globalThis.document; }
});

test('a cell that splits into more pages than its baseline fails; fewer is flagged; unrecorded is not judged', () => {
  const row = (pages, extra = {}) => ({ cell: 'roadmap.gallery p3', pages, block: [], flag: [], verdict: 'pass', ...extra });
  // #3131's commit: the roadmap card grew too tall for a phone page and split, with nothing clipped.
  const grew = cr.judgePages(row(3), 1);
  assert.equal(grew.verdict, 'fail');
  assert.deepEqual(grew.block, ['split-grew']);
  assert.match(grew.detail, /3 pages, baseline 1/);
  const shrank = cr.judgePages(row(1), 2);
  assert.equal(shrank.verdict, 'flag');
  assert.deepEqual(shrank.flag, ['split-shrank']);
  assert.equal(cr.judgePages(row(2), 2).verdict, 'pass');
  assert.equal(cr.judgePages(row(5), undefined).verdict, 'pass', 'a cell the baseline does not hold');
  assert.equal(cr.judgePages(row(0, { block: ['no-page'], verdict: 'fail' }), 1).block.join(), 'no-page', 'no page is already its own block');
  // A cell that already failed keeps its own block beside the split.
  const both = cr.judgePages(row(2, { block: ['clipped', 'silent-clip'], verdict: 'fail', detail: '"x" clipped' }), 1);
  assert.deepEqual(both.block, ['clipped', 'silent-clip', 'split-grew']);
  assert.match(both.detail, /^"x" clipped; 2 pages, baseline 1$/);
});

test('the page baseline records the reference profile only, and never a crashed cell', () => {
  const run = { results: [
    { profile: 'reference', family: 'strip', rows: [{ cell: 'b', pages: 2, block: [] }, { cell: 'a', pages: 1, block: [] }, { cell: 'c', pages: 0, block: ['crash'] }] },
    { profile: 'max-room', family: 'strip', rows: [{ cell: 'a', pages: 4, block: [] }] },
  ] };
  const rec = cr.pageBaselineFrom(run, 'abc12345');
  assert.deepEqual(rec.pages, { strip: { a: 1, b: 2 } });
  assert.deepEqual(Object.keys(rec.pages.strip), ['a', 'b'], 'sorted, so a re-record diffs cleanly');
  assert.equal(rec.head, 'abc12345');
});

test('a panes cell that splits into slides does not shift the cells after it', () => {
  const plain = (id) => ({ id, body: '## A.' });
  const panes = (id) => ({ id, body: '## A.\n\n<!-- @meta{pane=bar} -->\n- a\n\n<!-- @meta{pane=list} -->\n- b' });
  const cells = [plain('a'), panes('columns'), plain('roadmap')];
  // The deck closes the panes cell with a boundary slide.
  const deck = cr.buildCellDeck(cells, {}, 'portrait');
  assert.equal((deck.match(new RegExp(cr.CELL_BOUNDARY, 'g')) || []).length, 2, 'one boundary slide: its footer and its heading');
  assert.ok(!cr.buildCellDeck(cells, {}, 'portrait', { boundaries: false }).includes(cr.CELL_BOUNDARY), 'lint numbers the source slides');
  // At portrait `columns` became 3 slides (2, 3, 4), the boundary is 5, and roadmap (split into
  // pages 6, 6.2) is the third cell, not slide 3's.
  const slides = [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5', boundary: true }, { id: '6' }, { id: '6.2' }];
  const map = cr.cellBySlide(slides, cells);
  assert.deepEqual([...map], [[1, 1], [2, 2], [3, 2], [4, 2], [6, 3]]);
  const pages = cr.assignCells(slides.map((s) => ({ ...s, cell: Math.floor(Number(s.id)) })), cells);
  assert.deepEqual(pages.map((p) => p.cell), [1, 2, 2, 2, null, 3, 3]);
  // At 16:9 the panes cell stays one slide.
  assert.deepEqual([...cr.cellBySlide([{ id: '1' }, { id: '2' }, { id: '3', boundary: true }, { id: '4' }], cells)], [[1, 1], [2, 2], [4, 3]]);
});

test('slides that do not add up to the cells throw, rather than judge a cell by its neighbour', () => {
  const cells = [{ id: 'a', body: '## A.' }, { id: 'b', body: '## B.' }];
  assert.throws(() => cr.cellBySlide([{ id: '1' }], cells), /cell 2 \(b\) has no slide/);
  assert.throws(() => cr.cellBySlide([{ id: '1' }, { id: '2' }, { id: '3' }], cells), /1 slides past the last cell/);
  const panes = [{ id: 'p', body: '<!-- @meta{pane=bar} -->\n- a' }];
  assert.throws(() => cr.cellBySlide([{ id: '1' }, { id: '2' }], panes), /no boundary/);
});

test('a columns or rows class with ### panes gets a boundary, with no pane= marker', () => {
  // columns.gallery p3: the class alone splits its two ### panes at square, tall and strip.
  const classPanes = { id: 'columns.gallery p3', cls: 'columns ratio-45-55 no-spine', body: '## Two.\n\n### Left\n\n- a\n\n### Right\n\n- b' };
  assert.equal(cr.hasPanes(classPanes), true);
  assert.equal(cr.hasPanes({ id: 'list', cls: 'list', body: '## A.\n\n- one' }), false);
  const deck = cr.buildCellDeck([classPanes, { id: 'list', cls: 'list', body: '## A.' }], {}, 'portrait');
  assert.ok(deck.includes(cr.CELL_BOUNDARY));
  // Split into 2 slides, then the boundary, then the next cell: no slide is credited to a neighbour.
  assert.deepEqual([...cr.cellBySlide([{ id: '1' }, { id: '2' }, { id: '3', boundary: true }, { id: '4' }], [classPanes, { id: 'list', cls: 'list', body: '## A.' }])], [[1, 1], [2, 1], [4, 2]]);
});

test('a value that moves only a later slide of a cell is not "same"', () => {
  const box = (x) => ({ d: 0, p: -1, t: 'DIV', x, y: 0, w: 100, h: 50 });
  const geo = (x2) => ({ pages: 2, clipped: false, boxes: [box(0)], w: 800, h: 1000, rest: [{ pages: 1, clipped: false, boxes: [box(x2)], w: 800, h: 1000 }] });
  assert.equal(cr.compareCell(geo(0), geo(0)).verdict, 'same');
  const moved = cr.compareCell(geo(0), geo(40));
  assert.notEqual(moved.verdict, 'same');
  assert.match(moved.why, /^slide 2: /);
});

test('--write-pages refuses any run that is not whole, at the reference, and stable', () => {
  const ok = { only: null, from: null, cells: 'all', families: null, profiles: ['reference'], runs: 2, unstable: 0 };
  assert.equal(cr.pageWriteRefusal(ok), null);
  assert.match(cr.pageWriteRefusal({ ...ok, families: ['wide'] }), /every family/);
  assert.match(cr.pageWriteRefusal({ ...ok, profiles: ['max-room'] }), /reference profile only/);
  assert.match(cr.pageWriteRefusal({ ...ok, runs: 1 }), /repeat=2/);
  assert.match(cr.pageWriteRefusal({ ...ok, unstable: 3 }), /unstable/);
  assert.match(cr.pageWriteRefusal({ ...ok, cells: 'galleries' }), /cells=all/);
  assert.match(cr.pageWriteRefusal({ ...ok, only: ['kpi'] }), /cells=all/);
});

// ── after-merge delta (check-the-seam §6 C3, option D) ─────────────────────────────────────────────
const report = (rows) => ({ runs: [{ results: [{ profile: 'reference', family: 'wide', rows }] }] });
const row = (cell, verdict, block = []) => ({ cell, verdict, block, flag: [], lint: [], pages: 1 });

test('newFailures: a cell is new only when it fails at the head and did not fail at the parent', () => {
	const parent = report([row('a', 'pass'), row('b', 'fail', ['clipped']), row('c', 'flag'), row('d', 'pass')]);
	const head = report([row('a', 'fail', ['clipped']), row('b', 'fail', ['escaped']), row('c', 'fail', ['type-floor']), row('d', 'pass'), row('e', 'fail', ['silent-clip'])]);
	const found = cr.newFailures(head, parent);
	assert.deepEqual(found.map((f) => [f.cell, f.was]), [['a', 'pass'], ['c', 'flag'], ['e', 'absent']], 'b failed before (other reasons) and is not new; d passes');
	assert.deepEqual(found[0], { profile: 'reference', family: 'wide', cell: 'a', block: ['clipped'], detail: '', was: 'pass' });
});

test('newFailures: the key is profile, size and cell, and only the last run counts', () => {
	const parent = { runs: [{ results: [{ profile: 'reference', family: 'wide', rows: [row('a', 'pass')] }] }, { results: [{ profile: 'reference', family: 'wide', rows: [row('a', 'fail')] }, { profile: 'max-room', family: 'tall', rows: [row('a', 'fail')] }] }] };
	const head = { runs: [{ results: [{ profile: 'reference', family: 'wide', rows: [row('a', 'fail')] }, { profile: 'reference', family: 'tall', rows: [row('a', 'fail')] }, { profile: 'max-room', family: 'tall', rows: [row('a', 'fail')] }] }] };
	assert.deepEqual(cr.newFailures(head, parent).map((f) => `${f.profile}@${f.family}`), ['reference@tall'], 'the same cell at another size or profile is a different cell');
	assert.equal(cr.cellCount(head), 3);
});

test('newFailures: a gallery slide is matched by content, so an inserted slide renumbers nothing', () => {
	const g = (cell, key, verdict) => ({ ...row(cell, verdict, verdict === 'fail' ? ['clipped'] : []), key });
	const parent = report([g('kpi.gallery p1', 'aaa', 'pass'), g('kpi.gallery p2', 'bbb', 'fail')]);
	const head = report([g('kpi.gallery p1', 'new', 'pass'), g('kpi.gallery p2', 'aaa', 'pass'), g('kpi.gallery p3', 'bbb', 'fail')]);
	assert.deepEqual(cr.newFailures(head, parent), [], 'the old failure moved from p2 to p3 and is not new');
	const hidden = report([g('kpi.gallery p1', 'new', 'pass'), g('kpi.gallery p2', 'aaa', 'fail'), g('kpi.gallery p3', 'bbb', 'fail')]);
	assert.deepEqual(cr.newFailures(hidden, parent).map((f) => f.cell), ['kpi.gallery p2'], 'a real new failure on a position that failed before is still found');
	const twins = report([g('x.gallery p1', 'same', 'fail'), g('x.gallery p2', 'same', 'pass')]);
	assert.deepEqual(cr.newFailures(twins, report([g('x.gallery p1', 'same', 'fail'), g('x.gallery p2', 'same', 'pass')])), [], 'identical slides are told apart by order: the first still failed before');
	assert.equal(cr.newFailures(head, parent).length, 0);
	const edited = report([g('kpi.gallery p1', 'aaa', 'pass'), g('kpi.gallery p2', 'zzz', 'fail')]);
	assert.deepEqual(cr.newFailures(edited, parent).map((f) => f.was), ['new or edited slide'], 'a slide with no match before is named as new or edited, not absent');
	const keyless = report([row('kpi.gallery p1', 'pass'), row('kpi.gallery p2', 'fail', ['clipped'])]);
	assert.deepEqual(cr.newFailures(report([g('kpi.gallery p1', 'aaa', 'pass'), g('kpi.gallery p2', 'bbb', 'fail')]), keyless), [], 'against a report from before keys, cells match by id, so an old failure is not new');
});

test('deckCells: every cell carries a content key that ignores its position', () => {
	const fs = require('node:fs');
	const os = require('node:os');
	const path = require('node:path');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-cells-'));
	const write = (body) => { const f = path.join(dir, 'kpi.gallery.md'); fs.writeFileSync(f, body); return cr.deckCells(f); };
	const slide = (title) => `<!-- @meta{layout=kpi} -->\n\n## ${title}\n\n- 12%\n  - growth`;
	const a = write(`---\npalette: indaco\n---\n\n${slide('One')}\n\n---\n\n${slide('Two')}\n`);
	const b = write(`---\npalette: indaco\n---\n\n${slide('Zero')}\n\n---\n\n${slide('One')}\n\n---\n\n${slide('Two')}\n`);
	fs.rmSync(dir, { recursive: true, force: true });
	assert.equal(a.length, 2);
	assert.match(a[0].key, /^[0-9a-f]{12}$/);
	assert.deepEqual(b.slice(1).map((c) => c.key), a.map((c) => c.key), 'the same slides keep their keys after an insert');
	assert.notEqual(b[0].key, a[0].key);
});

test('formatNewFailures: none; one row per cell with its sizes and profiles; a cap; escapes', () => {
	const ctx = { cells: 10, scope: 'local', head: 'abc1234', parent: 'def5678' };
	assert.match(cr.formatNewFailures([], ctx), /^### Component matrix: no new failures\n\n10 cells, local scope, abc1234 compared with def5678\./);
	const f = (cell, profile, family, block, was = 'pass') => ({ cell, profile, family, block, was });
	const grouped = cr.formatNewFailures([f('kpi a|b', 'reference', 'wide', ['clipped']), f('kpi a|b', 'max-room', 'square', ['escaped']), f('kpi a|b', 'reference', 'square', ['clipped'], 'flag'), f('map', 'max-room', 'tall', ['type-floor'], 'absent')], ctx);
	assert.match(grouped, /^### Component matrix: 2 cells newly failing\n/);
	assert.match(grouped, /4 cell × profile × size results\./);
	assert.ok(grouped.includes('| kpi a\\|b | wide, square | 2 profiles, reference among them | clipped, escaped | pass, flag |'), grouped);
	assert.ok(grouped.includes('| map | tall | max-room | type-floor | absent |'));
	const slash = cr.formatNewFailures([f('a\\|b', 'reference', 'wide', ['x\ny'])], ctx);
	assert.ok(slash.includes('| a\\\\\\|b | wide | reference | x y | pass |'), 'a backslash is escaped before the pipe, so it cannot cancel the pipe\'s escape');
	const many = Array.from({ length: 5 }, (_, i) => f(`c${i}`, 'p', 'wide', []));
	const capped = cr.formatNewFailures(many, { ...ctx, max: 2 });
	assert.equal((capped.match(/^\| c\d/gm) || []).length, 2);
	assert.match(capped, /3 more cells in the job's artifact/);
});
