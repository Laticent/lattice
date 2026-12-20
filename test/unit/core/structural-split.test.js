/**
 * structural-split.js — the preprocessor the CLI export and the browser preview share.
 *
 * The contract that matters is PARITY: the Playground runs this on the browser engine's render and
 * must cut a deck into the same pages the CLI export does. The engine is the same module in both
 * places, so rendering here and splitting is the browser path, run in Node.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ss = require('../../../lib/engine/structural-split');
const { loadAll } = require('../../../lib/components');
const { createEngine } = require('../../../lib/engine');

const CAPACITY = ss.splitCapacityFrom(loadAll(path.join(__dirname, '..', '..', '..', 'lib', 'components')));
const engine = createEngine();

const DECK = (size) => `---
palette: indaco
${size ? `size: ${size}\n` : ''}---

<!-- @meta{layout=title} -->

# A deck

---

<!-- @meta{layout=inventory} -->

\`Eyebrow\`

## Four parts.

- **One.** First body.
- **Two.** Second body.
- **Three.** Third body.
- **Four.** Fourth body.

> The insight.
`;

const slideNumbers = (html) => ss.splitTopLevelSections(html).map((s) => (s.match(/data-lattice-slide="([^"]+)"/) || [])[1]);

test('stampSlideNumbers numbers each top-level section once and is idempotent', () => {
  const html = '<article class="lattice"><section a><section nested></section></section><section b></section></article>';
  const once = ss.stampSlideNumbers(html);
  assert.deepEqual(slideNumbers(once), ['1', '2']);
  assert.match(once, /<section nested>/, 'a nested section is not a slide and is not stamped');
  assert.equal(ss.stampSlideNumbers(once), once, 'a second pass changes nothing');
});

test('stampSlideNumbers takes a starting number for one slide of a deck', () => {
  const one = '<article class="lattice"><section a></section></article>';
  assert.deepEqual(slideNumbers(ss.stampSlideNumbers(one, 4)), ['4']);
});

test('splitApplies splits every family but wide, and a degenerate box never splits', () => {
  assert.equal(ss.splitApplies(1280, 720), false, 'hd is wide');
  assert.equal(ss.splitApplies(1080, 1350), true, 'portrait is tall');
  assert.equal(ss.splitApplies(1080, 1080), true, 'square');
  // familyFor(NaN) returns 'strip', which WOULD split: the finite guard is what keeps a box with
  // no dimensions on the 16:9 fallback.
  assert.equal(ss.splitApplies(undefined, undefined), false);
  assert.equal(ss.splitApplies(1080, 0), false);
});

test('splitCapacityFrom keeps every field the kernel reads, and only components that can split', () => {
  const map = ss.splitCapacityFrom([
    { name: 'a', capacity: { axis: 'item', hard: 6, sweet: 4, soft: 5, perPage: 1, relationship: 'sequence' } },
    { name: 'b', adapt: { capacity: { axis: 'row' } } },
    { name: 'c', split: { strategy: 'cover-cards' } },
    { name: 'd' },
  ]);
  assert.deepEqual(Object.keys(map).sort(), ['a', 'b', 'c']);
  assert.deepEqual(map.a, { axis: 'item', hard: 6, sweet: 4, soft: 5, perPage: 1, relationship: 'sequence', split: null });
  assert.equal(map.b.axis, 'row');
  assert.deepEqual(map.c.split, { strategy: 'cover-cards' });
});

test('a landscape deck passes through unsplit (only the slide stamp is added)', () => {
  const out = engine.render(DECK(''), 'indaco', { preview: true });
  const r = ss.structuralSplit(out.html, { deckSource: DECK(''), width: out.width, height: out.height, capacity: CAPACITY });
  assert.equal(r.changed, 0);
  assert.equal(r.applies, false, 'a wide box can never split, which a live host needs to know');
  assert.equal(r.html, ss.stampSlideNumbers(out.html));
});

test('a portrait deck splits on structure: cover, one row per page, the run numbered 2 · 2.2 …', () => {
  const md = DECK('portrait');
  const out = engine.render(md, 'indaco', { preview: true });
  const r = ss.structuralSplit(out.html, { deckSource: md, width: out.width, height: out.height, capacity: CAPACITY });
  assert.equal(r.changed, 1, 'the inventory slide splits; the title slide does not');
  assert.equal(r.applies, true);
  const nums = slideNumbers(r.html);
  assert.equal(nums[0], '1');
  assert.equal(nums[1], '2', 'the run opens on its cover, which keeps the authored number');
  assert.ok(nums.length >= 6, `cover + four rows at least, got ${nums.join(',')}`);
  assert.ok(nums.slice(2).every((n) => /^2\.\d+$/.test(n)), `continuation pages are numbered 2.k, got ${nums.join(',')}`);
  // The run-level adornments (railRun): every page but the last points at the next one. A
  // preprocessor that split but skipped them would pass every assertion above; this is the arm
  // that catches it (mutation-checked: returning the bare split fails here).
  const run = ss.splitTopLevelSections(r.html).slice(1);
  const body = run.filter((p) => /data-split-role="body"/.test(p));
  assert.equal(body.length, 4, 'one body page per row');
  assert.ok(body.slice(0, -1).every((p) => p.includes('lat-split-rel')), 'every body page but the last points at the next row');
  assert.ok(!body[body.length - 1].includes('lat-split-rel'), 'the last body page has nothing to point at');
  assert.ok(run.every((p) => /lat-rail|split-rail/.test(p)), 'every page of the run carries the k-of-N rail');
});

test('settle: a live preview paints the composed cover already lifted, so the runtime has nothing to move', () => {
  // The split composes its cover after the engine's masthead lift ran. Unsettled (the CLI), the
  // cover's heading and lead are bare children of the section, and the live runtime wraps them in
  // `.cell-stage` after first paint, which the owner saw as the cover jumping. Settled, every
  // lift-eligible page already has its stage, which is exactly the runtime mirror's skip rule.
  // `pagination: false`: a numbered cover is composed WITH its footer cell, and both the runtime
  // and this settle leave a footed frame alone (the next test). This one is the footer-less cover.
  const md = DECK('portrait').replace('palette: indaco\n', 'palette: indaco\npagination: false\n');
  const out = engine.render(md, 'indaco', { preview: true });
  const opts = { deckSource: md, width: out.width, height: out.height, capacity: CAPACITY };
  const cover = (html) => ss.splitTopLevelSections(html).find((p) => /data-split-role="cover"/.test(p));
  const stagedOrFramed = (p) => /^<section[^>]*>\s*<div class="cell-(stage|masthead)"/.test(p) || /<div class="cell-footer"/.test(p);
  assert.ok(!stagedOrFramed(cover(ss.structuralSplit(out.html, opts).html)), 'unsettled, the cover arrives unlifted');
  const settled = ss.structuralSplit(out.html, { ...opts, settle: true }).html;
  assert.ok(stagedOrFramed(cover(settled)), 'settled, the cover is already lifted');
  const forms = ss.splitTopLevelSections(settled).filter((p) => /^<section[^>]*\sclass="[^"]*\bform\b/.test(p));
  assert.ok(forms.length >= 5 && forms.every(stagedOrFramed), 'every lift-eligible page is lifted, and none twice');
  assert.equal(settled.match(/class="cell-stage"/g).length, forms.length);
});

test('settle leaves a numbered cover alone: its footer cell makes it a composed frame, as the runtime reads it', () => {
  // Page numbers are on by default, so the split composes the cover with its own `.cell-footer`.
  // The runtime mirror skips a section that has one (masthead-lift.js), so settle must too, or
  // the export and the live preview would draw two different covers.
  const md = DECK('portrait');
  const out = engine.render(md, 'indaco', { preview: true });
  const opts = { deckSource: md, width: out.width, height: out.height, capacity: CAPACITY };
  const cover = (html) => ss.splitTopLevelSections(html).find((p) => /data-split-role="cover"/.test(p));
  const unsettled = cover(ss.structuralSplit(out.html, opts).html);
  assert.match(unsettled, /<div class="cell-footer">/, 'the numbered cover carries its footer cell');
  assert.equal(cover(ss.structuralSplit(out.html, { ...opts, settle: true }).html), unsettled, 'settle leaves it byte for byte');
});

test('settle lifts only what the runtime mirror lifts: a sovereign page with a nested title is left alone', () => {
  // split-compare is sovereign and its title lives in `.compare-left > h2`. The DOM mirror only
  // lifts a TOP-LEVEL h2, so it leaves those pages as they are, and so does the export. The string
  // kernel alone is depth-blind there and pulled the nested title into a masthead band, so the
  // settled preview drew a page the PDF does not (found by an independent checker on
  // examples/social-grid.md, pages 4.2 and 4.3). Settle must leave every such page byte-identical.
  const fs = require('node:fs');
  const md = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'examples', 'social-grid.md'), 'utf8').replace(/\r\n/g, '\n').replace(/^(---\n[\s\S]*?)\n---\n/, (_m, fm) => `${fm.replace(/^size:.*$/m, '')}\nsize: portrait\n---\n`);
  const out = engine.render(md, 'indaco', { preview: true });
  const opts = { deckSource: md, width: out.width, height: out.height, capacity: CAPACITY };
  const pages = (html) => ss.splitTopLevelSections(html).filter((p) => /data-split-role="body"/.test(p) && /\sclass="[^"]*\bsplit-compare\b/.test(p));
  const plain = pages(ss.structuralSplit(out.html, opts).html);
  const settled = pages(ss.structuralSplit(out.html, { ...opts, settle: true }).html);
  assert.ok(plain.length >= 2, `social-grid still splits its compare slide at portrait (got ${plain.length} body pages)`);
  assert.deepEqual(settled, plain);
});

test('without a capacity map the split is a no-op, not a crash (an unbundled import)', () => {
  const md = DECK('portrait');
  const out = engine.render(md, 'indaco', { preview: true });
  assert.equal(ss.structuralSplit(out.html, { deckSource: md, width: out.width, height: out.height, capacity: null }).changed, 0);
});

test('a `<section` quoted in a comment, a <style> or an attribute is text, not a slide (#2329)', () => {
  const html = '<article class="lattice"><!-- <section> --><section a><style>/* <section> */</style><p title="<section>">x</p></section><section b></section></article>';
  assert.deepEqual(slideNumbers(ss.stampSlideNumbers(html)), ['1', '2']);
  assert.equal(ss.splitTopLevelSections(html).length, 2);
});

test('the page cap holds on the run actually built: exactly 64 pages ship, 65 ring (Fluid P1)', () => {
  // A checklist with a `#` title and no trailer gets no closing page, so its run is its members plus
  // a cover only when the masthead hoists. The cap counts what was BUILT, not an estimate.
  const deck = (n, trail) => `---\npalette: indaco\nsize: portrait\n---\n\n<!-- @meta{layout=checklist} -->\n\n# Launch checklist\n\n${Array.from({ length: n }, (_, i) => `- Item number ${i + 1}`).join('\n')}\n${trail ? '\n> The key insight here.\n' : ''}`;
  const pages = (md) => {
    const out = engine.render(md, 'indaco', { preview: true });
    return ss.splitTopLevelSections(ss.structuralSplit(out.html, { deckSource: md, width: out.width, height: out.height, capacity: CAPACITY }).html).length;
  };
  assert.equal(pages(deck(63, false)), 63, '63 members with no trailer is a 63-page run, under the cap');
  assert.equal(pages(deck(64, false)), 64);
  assert.equal(pages(deck(65, false)), 1, 'a 65-page run stays one page and rings');
  assert.equal(pages(deck(63, true)), 64, 'the closing page counts');
  assert.equal(pages(deck(64, true)), 1);
});

// A front-matter value lands in each section's open tag as ESCAPED attribute text. One that merely
// MENTIONS `data-lattice-slide=` used to read as an existing stamp, so stampSlideNumbers skipped
// every slide and the split lost its numbering (found by the red-team pass on #3051).
test('a front-matter header that mentions data-lattice-slide= does not switch off slide numbering', () => {
  const items = Array.from({ length: 30 }, (_, i) => `- Item ${i + 1}`).join('\n');
  const md = `---\npalette: indaco\nsize: 9:16\nheader: 'docs mention data-lattice-slide=1'\n---\n\n<!-- @meta{layout=agenda} -->\n\n# A\n\n${items}\n`;
  const out = engine.render(md, 'indaco', { preview: true });
  const r = ss.structuralSplit(out.html, { deckSource: md, width: out.width, height: out.height, capacity: CAPACITY });
  const opens = r.html.match(/<section\b[^>]*>/g) || [];
  assert.ok(opens.length > 1, 'the deck splits into pages');
  assert.equal(opens.filter((t) => /\sdata-lattice-slide="\d+(?:\.\d+)?"/.test(t)).length, opens.length, 'every page carries its own number');
});
