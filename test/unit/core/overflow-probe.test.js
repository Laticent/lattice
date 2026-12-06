/**
 * Unit: lib/core/overflow-probe.js — the cell-aware overflow probe.
 *
 * The probe is the ONE source of truth behind every overflow-measurement site
 * (preview watcher, export watcher, autosplit's measureOverflow). It must report
 * overflow when EITHER the section's own box overflows OR a bounded content cell
 * (overflow:clip) overflows internally — because a clipping cell hides its
 * overflow from `section.scrollHeight`. These tests drive it with plain fake
 * DOM nodes (the probe only reads scroll/client dims + querySelectorAll).
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const {
  CLIP_CELL_SELECTOR, IGNORED_CLIP_SELECTOR, IGNORED_BEARER_SELECTOR, probeSectionOverflow, PROBE_SRC,
  probeContentClipped, CONTENT_CLIPPED_SRC,
  probeFigureLegibility, LEGIBILITY_SRC, FIGURE_TEXT_FLOOR_RATIO,
} = require('../../../lib/core/overflow-probe');

// Minimal fake <section>: its own box dims + a list of "clip cell" children
// returned from querySelectorAll(selector). The selector is ignored by the fake
// (the test supplies the cells directly), which is fine — the probe's contract is
// "probe whatever querySelectorAll returns".
function fakeSection({ scrollHeight, clientHeight, scrollWidth = 0, clientWidth = 0, cells = [] }) {
  return {
    scrollHeight, clientHeight,
    scrollWidth: scrollWidth || clientWidth,
    clientWidth,
    querySelectorAll: () => cells,
  };
}
const cell = (sh, ch, sw = 0, cw = 0) => ({ scrollHeight: sh, clientHeight: ch, scrollWidth: sw || cw, clientWidth: cw });

const TOL = 12;

describe('overflow-probe', () => {
  test('no overflow → over=false', () => {
    const s = fakeSection({ scrollHeight: 700, clientHeight: 700 });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.over, false);
    assert.equal(r.vOver, false);
  });

  test('section itself overflows vertically → over=true (legacy path unchanged)', () => {
    const s = fakeSection({ scrollHeight: 830, clientHeight: 700 });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.over, true);
    assert.equal(r.vOver, true);
    assert.equal(r.scrollH, 830);
  });

  test('a clipping CELL overflows while the section reports zero → over=true', () => {
    // The regression the probe fixes: section box is exactly full (clip contains
    // the body), but the bounded cell is 110px over. Must still be detected.
    const s = fakeSection({
      scrollHeight: 700, clientHeight: 700,
      cells: [cell(828, 718)], // +110 internal overflow
    });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.over, true);
    assert.equal(r.vOver, true);
    // effective extent folds the cell overflow back in for the autosplit ratio
    assert.equal(r.scrollH, 700 + (828 - 718));
    assert.equal(r.clientH, 700);
    // overCells names the culprit by INDEX (never an element ref — PROBE_SRC
    // also runs across the emulator's page.evaluate serialization boundary).
    assert.deepEqual(r.overCells, [{ index: 0, dy: 110, dx: 0 }]);
  });

  test('overCells omits a cell whose spill sits at/under TOL — jitter, not a provable cause', () => {
    const s = fakeSection({
      scrollHeight: 700, clientHeight: 700,
      cells: [cell(706, 700)], // +6, under the 12px tolerance
    });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.overCells.length, 0);
  });

  test('overCells lists EVERY cell past TOL, each independently a genuine culprit', () => {
    const s = fakeSection({
      scrollHeight: 700, clientHeight: 700,
      cells: [cell(740, 700), cell(900, 700), cell(706, 700)], // +40, +200, +6(jitter)
    });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.deepEqual(r.overCells, [
      { index: 0, dy: 40, dx: 0 },
      { index: 1, dy: 200, dx: 0 },
    ]);
  });

  test('a sub-TOL cell jitter does NOT trip the ring', () => {
    const s = fakeSection({
      scrollHeight: 700, clientHeight: 700,
      cells: [cell(706, 700)], // +6, under the 12px tolerance
    });
    assert.equal(probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL).over, false);
  });

  test('horizontal cell overflow flags over but NOT vOver (autosplit can\'t fix width)', () => {
    const s = fakeSection({
      scrollHeight: 700, clientHeight: 700, clientWidth: 1280,
      cells: [cell(700, 700, 1500, 1280)], // +220 wide
    });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.over, true);
    assert.equal(r.vOver, false);
  });

  test('the largest cell overflow wins when several clip', () => {
    const s = fakeSection({
      scrollHeight: 700, clientHeight: 700,
      cells: [cell(740, 700), cell(900, 700)],
    });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.scrollH, 700 + 200);
  });

  test('a CENTERED cell whose scrollHeight under-reports is caught via child layout boxes', () => {
    // The blind spot: `justify-content:center` content that overflows spills off BOTH
    // edges; scrollHeight counts only the bottom half (here +6, under TOL), so the
    // legacy test reads clean while the head is clipped. The child-box spill (60 above
    // + 60 below the cell box) reveals the true 120px overflow.
    const r0 = { width: 1280, height: 360 };
    const centered = {
      scrollHeight: 706, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 100, bottom: 800, left: 0, right: 1280 }),
      children: [
        { getBoundingClientRect: () => ({ top: 40, bottom: 400, left: 0, right: 1280, ...r0 }) },   // spills 60 above
        { getBoundingClientRect: () => ({ top: 400, bottom: 860, left: 0, right: 1280, ...r0 }) },   // spills 60 below
      ],
    };
    const s = fakeSection({ scrollHeight: 700, clientHeight: 700, clientWidth: 1280, cells: [centered] });
    const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
    assert.equal(r.over, true, 'centered overflow must be detected');
    assert.equal(r.vOver, true);
    assert.equal(r.scrollH, 700 + 120, 'effective extent folds in the true 120px spill');
  });

  test('a CENTERED cell that genuinely fits (children within the box) → no overflow', () => {
    const fits = {
      scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 100, bottom: 800, left: 0, right: 1280 }),
      children: [
        { getBoundingClientRect: () => ({ top: 150, bottom: 450, left: 0, right: 1280, width: 1280, height: 300 }) },
        { getBoundingClientRect: () => ({ top: 460, bottom: 760, left: 0, right: 1280, width: 1280, height: 300 }) },
      ],
    };
    const s = fakeSection({ scrollHeight: 700, clientHeight: 700, clientWidth: 1280, cells: [fits] });
    assert.equal(probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL).over, false);
  });

  test('an OUT-OF-FLOW child (position:absolute) that spills is NOT counted — placement, not overflow', () => {
    // The #198 4K false-positive: a full-width <footer> docked INSIDE a half-width
    // `.panel-right` is position:absolute, so its layout box sits ~a panel-width to the
    // left of the cell — counting it as content spill tripped the ring on a clean slide.
    // The probe consults getComputedStyle (browser-only) to skip out-of-flow children.
    const prevGCS = global.getComputedStyle;
    global.getComputedStyle = (el) => ({ position: el._position || 'static' });
    try {
      const cell = {
        scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280,
        getBoundingClientRect: () => ({ top: 0, bottom: 700, left: 0, right: 1280 }),
        children: [
          // absolutely-positioned footer spilling 600px LEFT — must be ignored
          { _position: 'absolute', getBoundingClientRect: () => ({ top: 650, bottom: 690, left: -600, right: 1280, width: 1880, height: 40 }) },
          // the real in-flow body, fits cleanly
          { getBoundingClientRect: () => ({ top: 10, bottom: 690, left: 0, right: 1280, width: 1280, height: 680 }) },
        ],
      };
      const s = fakeSection({ scrollHeight: 700, clientHeight: 700, clientWidth: 1280, cells: [cell] });
      assert.equal(probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL).over, false, 'absolute child must not trip the ring');
      // …but a STATIC (in-flow) child spilling the same amount IS still caught.
      cell.children[0]._position = 'static';
      assert.equal(probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL).over, true, 'in-flow spill still caught');
    } finally {
      global.getComputedStyle = prevGCS;
    }
  });

  test('section base: an OUT-OF-FLOW decorative child that bleeds is NOT counted (moved logo / finish mark)', () => {
    // A finish mark (::before, not even a child) or a moved/scaled deck-logo bleeds past
    // the slide edge; raw scrollHeight/scrollWidth count it, false-tripping the ring. The
    // section base now measures FLOWED children only, so the decorative bleed is ignored
    // even though the raw dims are inflated.
    const prev = global.getComputedStyle;
    global.getComputedStyle = (el) => ({ position: el._position || 'static' });
    try {
      const s = {
        scrollHeight: 900, clientHeight: 700, scrollWidth: 1500, clientWidth: 1280, // raw INFLATED by the bleed
        getBoundingClientRect: () => ({ top: 0, bottom: 700, left: 0, right: 1280 }),
        children: [
          { _position: 'absolute', getBoundingClientRect: () => ({ top: -40, bottom: 900, left: 1100, right: 1500, width: 400, height: 940 }) }, // bleeding decorative layer
          { getBoundingClientRect: () => ({ top: 20, bottom: 680, left: 0, right: 1280, width: 1280, height: 660 }) }, // real content, fits
        ],
        querySelectorAll: () => [],
      };
      assert.equal(probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL).over, false, 'decorative bleed must not trip the ring');
    } finally {
      global.getComputedStyle = prev;
    }
  });

  test('section base: a real IN-FLOW spill IS still counted', () => {
    const prev = global.getComputedStyle;
    global.getComputedStyle = (el) => ({ position: el._position || 'static' });
    try {
      const s = {
        scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280,
        getBoundingClientRect: () => ({ top: 0, bottom: 700, left: 0, right: 1280 }),
        children: [
          { getBoundingClientRect: () => ({ top: 20, bottom: 820, left: 0, right: 1280, width: 1280, height: 800 }) }, // spills 120 below
        ],
        querySelectorAll: () => [],
      };
      const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
      assert.equal(r.over, true);
      assert.equal(r.vOver, true);
      assert.equal(r.scrollH, 700 + 120);
    } finally {
      global.getComputedStyle = prev;
    }
  });

  test('section base: a flowed child whose BOX fits but whose CONTENT overflows internally IS caught', () => {
    // The regression guard: a height-constrained body (flex:1 / min-height:0, overflow
    // visible) — e.g. a STAGE_DEFERRED chart/gantt body with no clip cell — keeps its box
    // inside the section while its descendant content spills. Child LAYOUT rects alone
    // would miss it; folding in the child's own scrollHeight−clientHeight restores it.
    const prev = global.getComputedStyle;
    global.getComputedStyle = (el) => ({ position: el._position || 'static' });
    try {
      const s = {
        scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280,
        getBoundingClientRect: () => ({ top: 0, bottom: 700, left: 0, right: 1280 }),
        children: [
          // box fits the section (bottom 690 < 700) BUT its content is 900 tall → +210 internal
          { scrollHeight: 900, clientHeight: 690, scrollWidth: 1280, clientWidth: 1280, getBoundingClientRect: () => ({ top: 10, bottom: 690, left: 0, right: 1280, width: 1280, height: 680 }) },
        ],
        querySelectorAll: () => [],
      };
      const r = probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL);
      assert.equal(r.over, true, 'internal descendant overflow of a fitting child must be caught');
      assert.equal(r.vOver, true);
      assert.equal(r.scrollH, 700 + 200, 'content bottom 690+210=900 → spill 200 past the section');
    } finally {
      global.getComputedStyle = prev;
    }
  });

  test('CLIP_CELL_SELECTOR names the current bounded content cells', () => {
    assert.match(CLIP_CELL_SELECTOR, /\.cell-stage/);
    assert.match(CLIP_CELL_SELECTOR, /\.panel-right/);
    assert.match(CLIP_CELL_SELECTOR, /\.compare-right/);
  });

  test('PROBE_SRC is the function source, for verbatim browser injection', () => {
    assert.equal(typeof PROBE_SRC, 'string');
    // reconstituting it yields a working probe (the emulator does exactly this)
    const reified = new Function('return (' + PROBE_SRC + ')')();
    const s = fakeSection({ scrollHeight: 700, clientHeight: 700, cells: [cell(828, 718)] });
    assert.equal(reified(s, CLIP_CELL_SELECTOR, TOL).over, true);
  });
});

// ── §8 rule 8 — the viewBox figure's legibility floor ───────────────────────────
// The overflow probe above is STRUCTURALLY blind to a container-responsive figure: it never
// spills its box, it shrinks its own labels instead. Driven with fake SVG nodes, since the probe
// only reads getBoundingClientRect / viewBox.baseVal / computed font-size.
describe('core: overflow-probe — probeFigureLegibility (§8 rule 8)', () => {
  // A fake <text> whose computed font-size the stubbed getComputedStyle below returns.
  const text = (fontSize, content = 'Label') => ({ textContent: content, __fs: fontSize });
  // A fake HTML label leaf inside a `<foreignObject>` (mermaid's htmlLabels): computed
  // font-size `fs`, laid out `oh` px tall, and `rh` px tall on the page after every transform.
  const htmlLabel = (fs, oh, rh, content = 'Label', extra = {}) => ({
    textContent: content, __fs: fs, children: [], childNodes: [{ nodeType: 3, textContent: content }],
    offsetHeight: oh, getBoundingClientRect: () => ({ width: 0, height: rh }), ...extra,
  });
  const foreignObject = (leaves) => ({ querySelectorAll: () => leaves });
  // Selector-aware, because the probe asks two questions of a figure: which `<text>` it can
  // measure, and which `<foreignObject>` labels it can size. `foreign: N` is N labels that never
  // laid out (offsetHeight 0) — the case that still has to say "unmeasured".
  const svg = ({ vbW = 300, vbH = 300, boxW = 300, boxH = 300, texts = [], foreign = 0, labels = [] }) => ({
    getBoundingClientRect: () => ({ width: boxW, height: boxH }),
    viewBox: { baseVal: { width: vbW, height: vbH } },
    querySelectorAll: (sel) => (sel === 'foreignObject'
      ? [...new Array(foreign).fill(null).map(() => foreignObject([htmlLabel(16, 0, 0)])), ...(labels.length ? [foreignObject(labels)] : [])]
      : texts),
  });
  // `clientHeight` is the slide height the ratio floor resolves against — 720px (a `hd` canvas),
  // so a ratio of 1/72 reads as an 10px floor and the arithmetic in these tests stays legible.
  const SLIDE_H = 720;
  const section = (figs, clientHeight = SLIDE_H) => ({
    clientHeight,
    querySelectorAll: (sel) => (sel === 'svg[viewBox]' ? figs : []),
  });
  /** A ratio that resolves to `px` on the default 720px slide. */
  const floorAt = (px) => px / SLIDE_H;

  // The probe reads getComputedStyle(t).fontSize; the fakes carry it on `__fs`.
  const withStubbedStyle = (fn) => {
    const had = Object.hasOwn(globalThis, 'getComputedStyle');
    const prev = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (el) => ({ fontSize: `${el.__fs}px` });
    try { return fn(); } finally {
      if (had) globalThis.getComputedStyle = prev; else delete globalThis.getComputedStyle;
    }
  };

  test('scale is applied: user units × the viewBox→box ratio is the ON-PAGE size', () => {
    withStubbedStyle(() => {
      // 11 user units in a 300-unit viewBox rendered into a 600px box → 22px on the page.
      const big = probeFigureLegibility(section([svg({ boxW: 600, boxH: 600, texts: [text(11)] })]), floorAt(8));
      assert.equal(big.minPx, 22);
      assert.equal(big.under, false);
      // …the SAME figure in a 150px box → 5.5px, which is below the floor.
      const small = probeFigureLegibility(section([svg({ boxW: 150, boxH: 150, texts: [text(11)] })]), floorAt(8));
      assert.equal(small.minPx, 5.5);
      assert.equal(small.under, true);
    });
  });

  test('the SMALLEST text decides — a legible title does not rescue a 5px tick label', () => {
    withStubbedStyle(() => {
      const r = probeFigureLegibility(section([svg({ texts: [text(24), text(11), text(5)] })]), floorAt(8));
      assert.equal(r.minPx, 5);
      assert.equal(r.count, 3);
      assert.equal(r.under, true);
    });
  });

  test('a non-square box takes the SMALLER ratio (preserveAspectRatio fits, it does not stretch)', () => {
    withStubbedStyle(() => {
      const r = probeFigureLegibility(section([svg({ boxW: 600, boxH: 150, texts: [text(10)] })]), floorAt(8));
      assert.equal(r.minPx, 5, 'the height ratio (0.5) governs, not the width ratio (2)');
    });
  });

  test('reported minPx rounds DOWN, so a flagged figure never prints as equal to its floor', () => {
    withStubbedStyle(() => {
      const r = probeFigureLegibility(section([svg({ boxW: 217, texts: [text(11) ] })]), floorAt(8));
      assert.ok(r.under, 'this is a genuine miss');
      assert.ok(r.minPx < r.floorPx, `${r.minPx} must read as below ${r.floorPx}`);
    });
  });

  test('an UNRENDERED figure is skipped, not measured at scale 1 (Anima hides the poster)', () => {
    withStubbedStyle(() => {
      // The in-place chart motion pair: the poster SVG hidden with `display: none` (no client
      // rects, a 0x0 box) and the live clone drawn beside it at full size. Before the skip, the
      // poster's 0x0 box left scale at 1 and its 7-unit labels read as 7px — under the floor.
      const hidden = { ...svg({ boxW: 0, boxH: 0, texts: [text(7)] }), getClientRects: () => [] };
      const live = { ...svg({ boxW: 900, boxH: 900, texts: [text(7)] }), getClientRects: () => [{}] };
      const r = probeFigureLegibility(section([hidden, live]), floorAt(8));
      assert.equal(r.count, 1, 'only the rendered clone is measured');
      assert.equal(r.minPx, 21);
      assert.equal(r.under, false);
      // Only a hidden figure → nothing to judge, the same null as no figure at all.
      assert.equal(probeFigureLegibility(section([hidden]), floorAt(8)), null);
    });
  });

  test('an UNRENDERED `data-fit-k` box is skipped too — the scaled arm matches the SVG arm', () => {
    withStubbedStyle(() => {
      // A scaled HTML box (no svg inside) at k 0.5 with 10px leaves → 5px on the page.
      const fitBox = (rects) => ({
        getAttribute: (n) => (n === 'data-fit-k' ? '0.5' : null),
        getClientRects: () => rects,
        querySelectorAll: (sel) => (sel === 'svg[viewBox]' ? [] : [text(10)]),
      });
      const sec = (box) => ({
        clientHeight: SLIDE_H,
        querySelectorAll: (sel) => (sel === '[data-fit-k]' ? [box] : []),
      });
      const shown = probeFigureLegibility(sec(fitBox([{}])), floorAt(8));
      assert.equal(shown.minPx, 5);
      assert.equal(shown.under, true, 'a rendered scaled box below the floor still flags');
      assert.equal(probeFigureLegibility(sec(fitBox([])), floorAt(8)), null, 'a hidden one is not judged');
    });
  });

  test('nothing to judge → null (never a false "legible")', () => {
    withStubbedStyle(() => {
      assert.equal(probeFigureLegibility(section([]), floorAt(8)), null, 'no figure');
      assert.equal(probeFigureLegibility(section([svg({ texts: [] })]), floorAt(8)), null, 'a figure with no text');
      assert.equal(probeFigureLegibility(section([svg({ texts: [text(11, '   ')] })]), floorAt(8)), null, 'whitespace-only text');
      assert.equal(probeFigureLegibility(section([svg({ texts: [text(11)] })]), 0), null, 'no floor given');
    });
  });

  test('mermaid HTML labels are SIZED: font-size x their real on-page scale, not skipped', () => {
    // Mermaid runs with htmlLabels, so a flowchart emits `<foreignObject>` HTML instead of SVG
    // `<text>`. Chromium scales that HTML by the viewBox transform, so the glyph on the page is
    // computed font-size x (post-transform rect height / laid-out offsetHeight).
    withStubbedStyle(() => {
      // 16px type laid out 24px tall, drawn 12px tall → scale 0.5 → 8px on the page.
      const r = probeFigureLegibility(section([svg({ labels: [htmlLabel(16, 24, 12), htmlLabel(16, 24, 18)] })]), floorAt(10));
      assert.equal(r.count, 2);
      assert.equal(r.minPx, 8);
      assert.equal(r.under, true, 'a flowchart shrunk under the floor is now caught');
      assert.equal(r.unmeasured, 0);
      // …and the same labels drawn at full size clear it.
      const ok = probeFigureLegibility(section([svg({ labels: [htmlLabel(16, 24, 24)] })]), floorAt(10));
      assert.equal(ok.minPx, 16);
      assert.equal(ok.under, false);
    });
  });

  test('mermaid HTML labels: text-bearing elements only, and the filmstrip scale K is taken back out', () => {
    withStubbedStyle(() => {
      // A wrapper with no text of its own is skipped: its larger font would mask the label.
      const wrapper = { ...htmlLabel(40, 50, 50), childNodes: [{ nodeType: 1 }] };
      const r = probeFigureLegibility(section([svg({ labels: [wrapper, htmlLabel(12, 18, 18)] })]), floorAt(8));
      assert.equal(r.count, 1);
      assert.equal(r.minPx, 12);
      // …but a label with a `<br>` in it — `<p>A<br>B</p>`, element child AND own text — is a
      // label. A leaf-only walk skipped it, and a diagram of wrapped labels read as "nothing".
      const wrapped = { ...htmlLabel(16, 40, 10, 'A B'), children: [{}], childNodes: [{ nodeType: 3, textContent: 'A' }, { nodeType: 1 }, { nodeType: 3, textContent: 'B' }] };
      const w = probeFigureLegibility(section([svg({ labels: [wrapped] })]), floorAt(8));
      assert.equal(w.count, 1);
      assert.equal(w.minPx, 4);
      assert.equal(w.under, true);
      // A section shown at half size (K = 0.5): the label's rect halves with it, and the probe
      // must still report its size ON THE SLIDE — 12px, not 6.
      const half = { ...section([svg({ labels: [htmlLabel(12, 18, 9)] })]), offsetHeight: 720, getBoundingClientRect: () => ({ height: 360 }) };
      assert.equal(probeFigureLegibility(half, floorAt(8)).minPx, 12);
    });
  });

  test('a figure whose labels the probe CANNOT size reports "unmeasured", never silence', () => {
    // A foreignObject label with no laid-out box (offsetHeight 0) has no on-page size to read.
    // Before the foreignObject arm, every mermaid flowchart came back this way; the honest
    // answer for the ones that still do is "not measured", never null ("nothing to judge").
    withStubbedStyle(() => {
      const r = probeFigureLegibility(section([svg({ texts: [], foreign: 39 })]), floorAt(8));
      assert.ok(r, 'must not be null — silence reads as a pass');
      assert.equal(r.count, 0);
      assert.equal(r.unmeasured, 1);
      assert.equal(r.under, false, 'unmeasured is never a failure either');
    });
  });

  test('a figure with no viewBox dims falls back to scale 1 rather than guessing', () => {
    withStubbedStyle(() => {
      const noVb = { getBoundingClientRect: () => ({ width: 600, height: 600 }), viewBox: null, querySelectorAll: () => [text(9)] };
      const r = probeFigureLegibility(section([noVb]), floorAt(8));
      assert.equal(r.minPx, 9);
      assert.equal(r.under, false);
    });
  });

  test('the floor is a FRACTION OF SLIDE HEIGHT, so one design gets one verdict on every preset', () => {
    // The same figure at the same design measures 5.2px on `square` and 23.7px on `4K`; an absolute
    // px floor therefore passed it on one preset and failed it on another. As a fraction of slide
    // height the two agree, which is what an invariant floor has to do.
    assert.equal(typeof FIGURE_TEXT_FLOOR_RATIO, 'number');
    assert.ok(FIGURE_TEXT_FLOOR_RATIO > 0.005 && FIGURE_TEXT_FLOOR_RATIO < 0.03, `implausible ratio: ${FIGURE_TEXT_FLOOR_RATIO}`);
    // One figure, one design, two canvases: the verdict must not change.
    withStubbedStyle(() => {
      const fig = (boxPx) => svg({ vbW: 300, vbH: 300, boxW: boxPx, boxH: boxPx, texts: [text(9)] });
      const short = probeFigureLegibility(section([fig(360)], 720), FIGURE_TEXT_FLOOR_RATIO);
      const tall = probeFigureLegibility(section([fig(1080)], 2160), FIGURE_TEXT_FLOOR_RATIO);
      assert.equal(short.under, tall.under, 'the same design got two verdicts on two presets');
      // Within a rounding step: `pct` is floored to two decimals, and the two scales differ in the
      // last binary place (9 × 1.2 is 10.799999…), which can land either side of a boundary.
      assert.ok(Math.abs(short.pct - tall.pct) <= 0.02, `ratio drifted: ${short.pct} vs ${tall.pct}`);
      // …and so is the POINT size the author is shown. This is the reason `minPt` exists:
      // the px differ by 3x across these two presets (3.6 vs 10.8) for one unchanged design,
      // so a label reporting px reported a different number every time the deck changed size.
      assert.ok(Math.abs(short.minPt - tall.minPt) <= 0.2, `pt drifted: ${short.minPt} vs ${tall.minPt}`);
      assert.notEqual(short.minPx, tall.minPx, 'the px genuinely differ — otherwise this proves nothing');
    });
  });

  test('minPt / floorPt report the same two sizes on the standard 960x540pt slide page', () => {
    withStubbedStyle(() => {
      // 720px slide, 1% floor → 7.2px, which on a 540pt-tall page is exactly 5.4pt. That
      // constant is what the label and the hint quote, on every preset.
      const r = probeFigureLegibility(
        section([svg({ vbW: 300, vbH: 300, boxW: 300, boxH: 300, texts: [text(6.6)] })], 720),
        FIGURE_TEXT_FLOOR_RATIO,
      );
      assert.equal(r.floorPx, 7.2);
      assert.equal(r.floorPt, 5.4, 'the floor in points is a constant — that is the whole point of it');
      // 6.6px of 720 → 0.91667% → 4.95pt, floored to 4.9 for the same reason minPx floors:
      // a flagged figure must never print as EQUAL to the minimum it missed.
      assert.equal(r.minPt, 4.9);
      assert.ok(r.minPt < r.floorPt, `${r.minPt}pt must read as below ${r.floorPt}pt`);
    });
  });

  test('the floor in points holds across presets, where the floor in px does not', () => {
    withStubbedStyle(() => {
      const at = (h) => probeFigureLegibility(
        section([svg({ vbW: 300, vbH: 300, boxW: 300, boxH: 300, texts: [text(4)] })], h),
        FIGURE_TEXT_FLOOR_RATIO,
      );
      const [hd, square, uhd] = [at(720), at(1080), at(2160)];
      assert.equal(hd.floorPt, 5.4);
      assert.equal(square.floorPt, 5.4);
      assert.equal(uhd.floorPt, 5.4, 'one number an author can carry between decks');
      assert.deepEqual([hd.floorPx, square.floorPx, uhd.floorPx], [7.2, 10.8, 21.6],
        'while the px floor is three different numbers for one rule — what the old label printed');
    });
  });

  test('the unmeasured branch reports the floor in points too', () => {
    withStubbedStyle(() => {
      // A mermaid flowchart: labels are <foreignObject> HTML the probe cannot size. It comes
      // back "not measured", and the two branches must describe the same floor in the same
      // units — this one returned `floorPx` alone when `minPt` was first added.
      //
      // NOTE WHAT THIS DOES NOT CLAIM. Nothing reads either field on this branch today: the
      // emulator's `TYPE FLOOR NOT MEASURED` line prints page numbers only, and
      // lib/core/split-verdict.js forwards `leg.unmeasured` as a NUMBER rather than the
      // object. An earlier version of this comment said the emulator prints the floor here,
      // which is false. The field is pinned as SHAPE PARITY between two branches of one
      // return type — so a future caller that does read it gets the units the measured
      // branch reports, instead of a silent `undefined`.
      const r = probeFigureLegibility(section([svg({ texts: [], foreign: 39 })], 720), FIGURE_TEXT_FLOOR_RATIO);
      assert.equal(r.under, false);
      assert.equal(r.unmeasured, 1);
      assert.equal(r.floorPt, 5.4);
    });
  });

  test('a slide with no measurable height is not judged (never a divide-by-zero verdict)', () => {
    withStubbedStyle(() => {
      assert.equal(probeFigureLegibility(section([svg({ texts: [text(11)] })], 0), FIGURE_TEXT_FLOOR_RATIO), null);
    });
  });

  test('LEGIBILITY_SRC re-inflates and behaves identically (it is injected as a string)', () => {
    withStubbedStyle(() => {
      const reified = new Function('return (' + LEGIBILITY_SRC + ')')();
      const s = section([svg({ boxW: 150, boxH: 150, texts: [text(11)] })]);
      assert.deepEqual(reified(s, 8), probeFigureLegibility(s, 8));
    });
  });
});

describe('overflow-probe: the SQUEEZED child (a flex cell that reports it fits)', () => {
  // The third measurement blind spot. `section.checklist > .cell-stage` distributes its rows,
  // so a `<ul>` wanting more room than it gets is SHRUNK rather than allowed to spill: the
  // cell's own `scrollHeight - clientHeight` is 0, the rect walk finds no geometric spill, and
  // the rows are simply drawn on top of each other. Every level of the geometry says "fits".
  //
  // These pin the mechanism AND its two false-positive guards. Before them, deleting the whole
  // squeezed branch was invisible to 4363 unit + 571 integration tests, while a committed demo
  // deck silently lost a split — the same shape as the vacuous `col` tests §12 already caught.
  const styled = (overflowY) => ({ position: 'static', overflowY, overflowX: 'visible' });
  const withStyles = (fn) => {
    const prev = global.getComputedStyle;
    global.getComputedStyle = (el) => styled(el._ovy || 'visible');
    try { return fn(); } finally { global.getComputedStyle = prev; }
  };
  // A clip cell `h` px tall at y=0, holding one child. The cell's own dims say it fits —
  // that is the whole premise: the squeeze is invisible above the child.
  const cellWith = (child, h = 1000) => ({
    scrollHeight: h, clientHeight: h, scrollWidth: 1280, clientWidth: 1280,
    getBoundingClientRect: () => ({ top: 0, bottom: h, left: 0, right: 1280 }),
    children: [child],
  });
  const section = (c, h = 1000) => ({
    scrollHeight: h, clientHeight: h, scrollWidth: 1280, clientWidth: 1280,
    querySelectorAll: () => [c],
  });

  test('a crushed child whose content clears the cell IS overflow', () => {
    // The real case: flex shrank the `<ul>` to 700px, its content wants 1000 → the last 300px
    // of rows paint past the cell's bottom edge, where the cell clips them away.
    const child = {
      scrollHeight: 1000, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 100, bottom: 800, left: 0, right: 1280, width: 1280, height: 700 }),
    };
    const r = withStyles(() => probeSectionOverflow(section(cellWith(child)), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, true, 'the squeezed child must be caught — nothing else in the geometry can see it');
    assert.equal(r.scrollH, 1000 + 100, 'content bottom 800+300=1100 → 100px past the cell');
  });

  test('a crushed MIDDLE child that paints over its SIBLING is overflow, though it never reaches the cell edge', () => {
    // The case a "does it clear the cell's bottom edge" test misses, and the one that actually
    // shipped: on examples/split-relationship.md the checklist's `<ul>` was squeezed to 125px
    // with 375px of content and drew its rows straight over the closing paragraph and the key
    // insight below it — text on top of text, no warning, and three splits silently lost. The
    // limit for a non-final child is the NEXT sibling's top, not the cell's bottom.
    const crushed = {
      scrollHeight: 375, clientHeight: 125, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 300, bottom: 425, left: 0, right: 1280, width: 1280, height: 125 }),
    };
    const after = {
      scrollHeight: 300, clientHeight: 300, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 425, bottom: 725, left: 0, right: 1280, width: 1280, height: 300 }),
    };
    const cell = {
      scrollHeight: 1000, clientHeight: 1000, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 0, bottom: 1000, left: 0, right: 1280 }),
      children: [crushed, after],
    };
    const r = withStyles(() => probeSectionOverflow(section(cell), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, true, '250px of rows painting over the next block is overflow, cell edge or not');
  });

  test('a sibling BESIDE this child is not a line it can cover — the limit falls back to the cell', () => {
    // THE FALSE POSITIVE THE SIBLING LIMIT CREATES IN A MULTI-COLUMN CELL, measured on
    // `math matrix` after it moved onto the Form frame. The stage is a two-track grid:
    // a 672x206 equation at y=294..500 and a 448x319 legend at y=237..556, side by side,
    // both comfortably inside a 438px cell. Nothing overlaps and nothing is clipped.
    //
    // The equation's `<p>` reports 2px of inner overflow, which is not a squeeze — it is
    // KaTeX. Display math is built from negative-offset `vlist` struts, so every box
    // around it reports phantom hidden pixels (the `.katex-display` span reports 10; an
    // inner `<span>` reports 280 at clientHeight 0). Measured against the LEGEND's top,
    // 2px of phantom became dy=265, `over: true`, and a "Content clipped" badge on a
    // slide with nothing clipped.
    //
    // Multi-column clip cells are not exotic — `citation-card` (split / margin / triptych),
    // `inventory` (editorial), `math` (feature, matrix), `redline` (split / three-col),
    // `split-panel` and `team-profile` (sides) all build one — so a child that reports
    // phantom inner overflow is all this ever needed. (`kpi` is NOT one, and "the legal
    // components" is `citation-card` alone: every other legal stage is `flex-direction:
    // column`. An earlier draft of this note named both and was wrong.)
    const equation = {
      scrollHeight: 208, clientHeight: 206, scrollWidth: 672, clientWidth: 672,
      getBoundingClientRect: () => ({ top: 294, bottom: 500, left: 0, right: 672, width: 672, height: 206 }),
    };
    const legend = {
      scrollHeight: 319, clientHeight: 319, scrollWidth: 448, clientWidth: 448,
      getBoundingClientRect: () => ({ top: 237, bottom: 556, left: 704, right: 1152, width: 448, height: 319 }),
    };
    const cell = {
      scrollHeight: 616, clientHeight: 616, scrollWidth: 1152, clientWidth: 1152,
      getBoundingClientRect: () => ({ top: 178, bottom: 616, left: 0, right: 1152 }),
      children: [equation, legend],
    };
    const r = withStyles(() => probeSectionOverflow(section(cell), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, false, 'the legend is beside the equation, not below it — its top is not a limit');
  });

  test('a crushed child in a multi-column cell is still caught at the CELL edge', () => {
    // The conservative half survives: dropping the sibling limit must not make a
    // multi-column cell blind. Same two-column shape, but the left child is genuinely
    // crushed — 200px of box holding 700px of content, which clears the cell's bottom.
    const crushed = {
      scrollHeight: 700, clientHeight: 200, scrollWidth: 672, clientWidth: 672,
      getBoundingClientRect: () => ({ top: 300, bottom: 500, left: 0, right: 672, width: 672, height: 200 }),
    };
    const beside = {
      scrollHeight: 319, clientHeight: 319, scrollWidth: 448, clientWidth: 448,
      getBoundingClientRect: () => ({ top: 237, bottom: 556, left: 704, right: 1152, width: 448, height: 319 }),
    };
    const cell = {
      scrollHeight: 616, clientHeight: 616, scrollWidth: 1152, clientWidth: 1152,
      getBoundingClientRect: () => ({ top: 178, bottom: 616, left: 0, right: 1152 }),
      children: [crushed, beside],
    };
    const r = withStyles(() => probeSectionOverflow(section(cell), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, true, '500+500=1000 is 384px past the cell bottom — still overflow');
  });

  test('a crushed child that overprints a LATER same-column sibling is still caught', () => {
    // THE UNDER-REPORT THE BESIDE-GUARD CREATES IF IT BREAKS ON THE FIRST SIBLING, found by
    // an independent checker and reproduced. A 2x2 auto-placed grid in one clip cell: `A`
    // crushed in column 1 row 1, `B` beside it in column 2, `C` directly under `A` in
    // column 1 row 2. `A`'s next DOM sibling is `B`, which the guard correctly refuses —
    // and if the loop stops there it never reaches `C`, the box `A` is actually painting
    // over. `A`'s content runs to 288+290=578 and `C` begins at 408, so 170px of overprint
    // is reported as zero — measured against the cell's own bottom at 616, `past` comes out
    // negative and the whole squeeze disappears. That is the direction the note in the
    // probe calls "worse". The scan must continue past a sibling it rejects.
    const crushed = {
      scrollHeight: 400, clientHeight: 110, scrollWidth: 576, clientWidth: 576,
      getBoundingClientRect: () => ({ top: 178, bottom: 288, left: 64, right: 640, width: 576, height: 110 }),
    };
    const beside = {
      scrollHeight: 300, clientHeight: 300, scrollWidth: 576, clientWidth: 576,
      getBoundingClientRect: () => ({ top: 178, bottom: 478, left: 640, right: 1216, width: 576, height: 300 }),
    };
    const below = {
      scrollHeight: 200, clientHeight: 200, scrollWidth: 576, clientWidth: 576,
      getBoundingClientRect: () => ({ top: 408, bottom: 608, left: 64, right: 640, width: 576, height: 200 }),
    };
    const cell = {
      scrollHeight: 438, clientHeight: 438, scrollWidth: 1152, clientWidth: 1152,
      getBoundingClientRect: () => ({ top: 178, bottom: 616, left: 64, right: 1216 }),
      children: [crushed, beside, below],
    };
    const r = withStyles(() => probeSectionOverflow(section(cell), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, true, '170px painting over the box below it is overflow, whatever sits beside it');
    // The section fake reports clientHeight 1000; `scrollH` is that plus the cell's `dy`.
    assert.equal(r.scrollH, 1000 + 170, 'measured against `below` (408), not against `beside` and not against the cell (616)');
  });

  test('a sibling in ANOTHER COLUMN that merely starts lower is not a limit either', () => {
    // The mirror of the test above, and the reason the guard tests BOTH axes. Measured on
    // `citation-card margin`: a column-1 citation paragraph, a column-2 quote whose top is
    // ABOVE it (correctly rejected on the vertical test alone), and a column-3 margin list
    // 640px to the right whose top is BELOW it. With only a vertical test, continuing the
    // scan past the quote reaches that list and takes its top — a limit for a box the
    // child cannot reach in any direction.
    // The citation is genuinely CRUSHED — 72px of box holding 222px of content — so its
    // content bottom (3288) sits BELOW the margin list's top (3230). Without that, the
    // subtraction is negative whichever limit is taken and the fixture cannot tell the two
    // implementations apart: an earlier cut of this test gave the citation 2px of hidden
    // content and passed with the horizontal test deleted, which is exactly the vacuous
    // shape this file has been caught shipping before.
    const citation = {
      scrollHeight: 222, clientHeight: 72, scrollWidth: 230, clientWidth: 230,
      getBoundingClientRect: () => ({ top: 3066, bottom: 3138, left: 64, right: 294, width: 230, height: 72 }),
    };
    const quote = {
      scrollHeight: 442, clientHeight: 442, scrollWidth: 576, clientWidth: 576,
      getBoundingClientRect: () => ({ top: 3060, bottom: 3502, left: 326, right: 902, width: 576, height: 442 }),
    };
    const marginNote = {
      scrollHeight: 102, clientHeight: 102, scrollWidth: 282, clientWidth: 282,
      getBoundingClientRect: () => ({ top: 3230, bottom: 3332, left: 934, right: 1216, width: 282, height: 102 }),
    };
    const cell = {
      scrollHeight: 600, clientHeight: 600, scrollWidth: 1152, clientWidth: 1152,
      getBoundingClientRect: () => ({ top: 3040, bottom: 3640, left: 64, right: 1216 }),
      children: [citation, quote, marginNote],
    };
    const r = withStyles(() => probeSectionOverflow(section(cell), CLIP_CELL_SELECTOR, TOL));
    // 3138 + 150 = 3288, well inside the cell's 3640 bottom. Measured against the margin
    // list's top at 3230 it would read 58px of overflow; measured against the column it is
    // actually in, there is none.
    assert.equal(r.over, false, 'neither sibling shares the citation\'s column — the limit is the cell');
  });

  test('the beside-guard answers the same at scale 1 and at scale 1.5', () => {
    // THE TOLERANCE MUST BE IN LAYOUT PX. `r`/`nr` are visual px; `hidden` and `TOL` are
    // layout px. A bare `- 1` is `1/K` layout px, so the same slide answered `over: true`
    // at K=1 and `over: false` at K=1.5 for a successor sitting 0.8 layout px above the
    // crushed child's bottom — contradicting the scale-independence asserted above.
    const build = (K) => {
      const v = (n) => n * K; // layout px → visual px
      const crushed = {
        scrollHeight: 400, clientHeight: 100, scrollWidth: 1152, clientWidth: 1152,
        getBoundingClientRect: () => ({ top: v(0), bottom: v(100), left: v(0), right: v(1152), width: v(1152), height: v(100) }),
      };
      // 0.8 LAYOUT px above the crushed child's bottom — still the box below it.
      const after = {
        scrollHeight: 200, clientHeight: 200, scrollWidth: 1152, clientWidth: 1152,
        getBoundingClientRect: () => ({ top: v(99.2), bottom: v(299.2), left: v(0), right: v(1152), width: v(1152), height: v(200) }),
      };
      const cell = {
        scrollHeight: 1000, clientHeight: 1000, scrollWidth: 1152, clientWidth: 1152,
        getBoundingClientRect: () => ({ top: v(0), bottom: v(1000), left: v(0), right: v(1152) }),
        children: [crushed, after],
      };
      return {
        scrollHeight: 1000, clientHeight: 1000, scrollWidth: 1152, clientWidth: 1152,
        offsetHeight: 1000, // rect.height / offsetHeight === K
        getBoundingClientRect: () => ({ top: 0, bottom: v(1000), left: 0, right: v(1152), height: v(1000) }),
        querySelectorAll: () => [cell],
      };
    };
    const at1 = withStyles(() => probeSectionOverflow(build(1), CLIP_CELL_SELECTOR, TOL));
    const at15 = withStyles(() => probeSectionOverflow(build(1.5), CLIP_CELL_SELECTOR, TOL));
    assert.equal(at1.over, at15.over, 'the verdict must not depend on the host scale');
    assert.equal(at1.scrollH, at15.scrollH, 'and neither must the magnitude');
  });

  test('a child hiding pixels into EMPTY space inside the cell is NOT overflow', () => {
    // The gallery `cycle` page: a `<ul>` hiding 43px in a cell with a third of its height free.
    // The content lands in blank space; nothing is lost. Summing hidden pixels called this an
    // overflow and printed "⚠ OVERFLOW … CLIPPED" on a page that plainly fits.
    const child = {
      scrollHeight: 654, clientHeight: 611, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 0, bottom: 611, left: 0, right: 1280, width: 1280, height: 611 }),
    };
    const r = withStyles(() => probeSectionOverflow(section(cellWith(child)), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, false, '611+43=654 is well inside a 1000px cell');
  });

  test('a child that CLIPS ITS OWN overflow is doing its job, not overflowing the slide', () => {
    // `.chart-body` wraps a container-responsive figure at `overflow: hidden` and steadily
    // reports ~43 hidden px. Counted, it produced a false CLIPPED warning on two shipped decks
    // — and fed `resplitDoc`, which cut a fitting slide into half-empty pages.
    // The measured shape from examples/portrait-gantt-statechart.md p4: cell 1423, child box
    // 1355 (fits), child content 1398.
    const child = {
      _ovy: 'hidden',
      scrollHeight: 1398, clientHeight: 1355, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 0, bottom: 1355, left: 0, right: 1280, width: 1280, height: 1355 }),
    };
    const r = withStyles(() => probeSectionOverflow(section(cellWith(child, 1423), 1423), CLIP_CELL_SELECTOR, TOL));
    assert.equal(r.over, false, "a designed clip box's hidden pixels are not the slide's overflow");
  });

  test('…and that still holds when the clip box FILLS the cell — where geometry alone cannot tell', () => {
    // The case that needs the overflow-style check and not just the edge arithmetic: a
    // `flex: 1` figure wrapper whose box ends exactly at the cell's bottom. Its hidden pixels
    // now DO compute as "past the edge", so only the fact that it clips them itself
    // distinguishes a designed clip box from a squeezed child painting over its siblings.
    const box = (ovy) => ({
      _ovy: ovy,
      scrollHeight: 1043, clientHeight: 1000, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: () => ({ top: 0, bottom: 1000, left: 0, right: 1280, width: 1280, height: 1000 }),
    });
    const clipped = withStyles(() => probeSectionOverflow(section(cellWith(box('hidden'))), CLIP_CELL_SELECTOR, TOL));
    assert.equal(clipped.over, false, 'it clips its own 43px — that is the design, not a slide overflow');
    const visible = withStyles(() => probeSectionOverflow(section(cellWith(box('visible'))), CLIP_CELL_SELECTOR, TOL));
    assert.equal(visible.over, true, 'the same 43px with visible overflow paints past the cell and IS lost');
  });
});

// ── The measurement must not depend on how the HOST scales the slide ──────────
// `getBoundingClientRect()` is the VISUAL box (a transform scales it) while
// scrollHeight/clientHeight/offsetHeight are transform-blind LAYOUT px. The probe
// mixes both, so on a scaled section the two arrive in different units. That is not
// hypothetical: the docs-site filmstrip scales every `<section>` to the preview pane
// (docs/src/playground/deck-preview.js) while the Studio scales the IFRAME instead,
// so the SAME over-stuffed slide measured 30px over in one surface and 17px over in
// the other — and with TOL at 12, that is a red ring versus silence. Each case below
// asserts the SAME verdict and the SAME magnitude at scale 1 and at scale 0.543.
describe('overflow-probe: scale invariance (the host may transform the slide)', () => {
  const styled = () => ({ position: 'static', overflowY: 'visible', overflowX: 'visible' });
  const withStyles = (fn) => {
    const prev = global.getComputedStyle;
    global.getComputedStyle = () => styled();
    try { return fn(); } finally { global.getComputedStyle = prev; }
  };
  // Build the same slide twice: `k` scales every RECT (what a CSS transform does)
  // and leaves every scroll/client/offset dim alone (what it does not). The crushed
  // child has REAL SLACK below it (bottom 425, next sibling at 525): without slack the
  // scaled terms cancel and the bug hides, which is exactly how the first version of
  // this test passed against the unfixed probe.
  const rectAt = (k) => (top, bottom) => () => ({ top: top * k, bottom: bottom * k, left: 0, right: 1280 * k, width: 1280 * k, height: (bottom - top) * k });
  const scaled = (k) => {
    const rect = rectAt(k);
    const crushed = { scrollHeight: 375, clientHeight: 125, scrollWidth: 1280, clientWidth: 1280, getBoundingClientRect: rect(300, 425) };
    const after = { scrollHeight: 300, clientHeight: 300, scrollWidth: 1280, clientWidth: 1280, getBoundingClientRect: rect(525, 825) };
    const cell = {
      scrollHeight: 1000, clientHeight: 1000, scrollWidth: 1280, clientWidth: 1280,
      getBoundingClientRect: rect(0, 1000), children: [crushed, after],
    };
    return {
      scrollHeight: 1000, clientHeight: 1000, scrollWidth: 1280, clientWidth: 1280,
      offsetHeight: 1000, getBoundingClientRect: rect(0, 1000),
      querySelectorAll: () => [cell], children: [cell],
    };
  };

  test('a squeezed child measures the same at scale 1 and scale 0.543', () => {
    const full = withStyles(() => probeSectionOverflow(scaled(1), CLIP_CELL_SELECTOR, TOL));
    const small = withStyles(() => probeSectionOverflow(scaled(0.543), CLIP_CELL_SELECTOR, TOL));
    assert.equal(full.over, true);
    assert.equal(small.over, true, 'the filmstrip must not scale a real overflow away');
    assert.ok(Math.abs(full.scrollH - small.scrollH) < 1, `scrollH ${full.scrollH} vs ${small.scrollH} — the verdict must not depend on the pane width`);
    assert.ok(Math.abs(full.overCells[0].dy - small.overCells[0].dy) < 1, 'the per-cell cause measure travels in layout px too');
  });

  test('the SECTION-level fold measures the same at either scale', () => {
    // The other half of the mix: a body whose BOX fits but whose content spills is
    // folded onto its rect bottom (layout px onto visual px). Unfixed, the same
    // fixture reports scrollH 1000 at scale 1 and 1037.1 at scale 0.543 — a slide
    // that measures as fitting in one surface and 37px over in the other, purely
    // from the pane's scale.
    const secWith = (k) => {
      const rect = rectAt(k);
      const body = { scrollHeight: 900, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280, getBoundingClientRect: rect(0, 700) };
      return {
        scrollHeight: 1000, clientHeight: 1000, scrollWidth: 1280, clientWidth: 1280,
        offsetHeight: 1000, getBoundingClientRect: rect(0, 1000),
        querySelectorAll: () => [], children: [body],
      };
    };
    const full = withStyles(() => probeSectionOverflow(secWith(1), CLIP_CELL_SELECTOR, TOL));
    const small = withStyles(() => probeSectionOverflow(secWith(0.543), CLIP_CELL_SELECTOR, TOL));
    assert.ok(Math.abs(full.scrollH - small.scrollH) < 1, `scrollH ${full.scrollH} vs ${small.scrollH}`);
  });

  test('a figure’s legibility is measured in layout px, not in the pane’s scaled px', () => {
    // Same figure, same slide, previewed at two scales. Before this, a 0.543-scaled
    // section reported every glyph at 0.543× its real size — so a perfectly legible
    // chart tripped the type-floor alarm purely for being previewed in a narrow pane.
    const fig = (k) => ({
      getBoundingClientRect: () => ({ width: 600 * k, height: 400 * k }),
      viewBox: { baseVal: { width: 600, height: 400 } },
      querySelectorAll: (sel) => (sel === 'text' ? [{ textContent: 'label' }] : []),
    });
    const section = (k) => ({
      clientHeight: 720, offsetHeight: 720,
      getBoundingClientRect: () => ({ height: 720 * k }),
      querySelectorAll: () => [fig(k)],
    });
    const prev = global.getComputedStyle;
    global.getComputedStyle = () => ({ fontSize: '12px' });
    try {
      const full = probeFigureLegibility(section(1), FIGURE_TEXT_FLOOR_RATIO);
      const small = probeFigureLegibility(section(0.543), FIGURE_TEXT_FLOOR_RATIO);
      assert.equal(full.under, false, '12px in a 1:1 viewBox clears a 7.2px floor');
      assert.equal(small.under, false, 'and it still clears it when the host scales the slide down');
      assert.ok(Math.abs(full.minPx - small.minPx) < 0.2, `minPx ${full.minPx} vs ${small.minPx}`);
    } finally {
      global.getComputedStyle = prev;
    }
  });
});

describe('probeContentClipped — did the clip actually CUT anything?', () => {
  // A REAL DOM, not element fakes. The first implementation of this probe walked
  // element leaves, and fakes shaped `{ children: [], textContent }` made that look
  // correct — while in the real engine `breaks: true` gives every wrapped paragraph
  // <br> children, so the text-owning element is not a leaf and the probe went blind
  // to most prose in the product. The fixtures could not express the bug, so they
  // could not catch it. These build actual nodes and stub only the geometry, which
  // jsdom does not compute.
  const { JSDOM } = require('jsdom');

  // Text occupies its parent element's box — enough to model "does this line cross
  // the clip edge" without a layout engine.
  function mount(html, rects, { clipBoxes = [] } = {}) {
    const dom = new JSDOM('<!doctype html><body>' + html + '</body>');
    const { window } = dom;
    const doc = window.document;
    for (const [sel, r] of Object.entries(rects)) {
      for (const el of doc.querySelectorAll(sel)) el.__rect = r;
    }
    window.Element.prototype.getBoundingClientRect = function () {
      return this.__rect || { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
    };
    window.Range.prototype.getClientRects = function () {
      const host = this.startContainer.parentElement;
      const r = host?.__rect;
      return r ? [r] : [];
    };
    const clipSet = new Set(clipBoxes.flatMap((sel) => [...doc.querySelectorAll(sel)]));
    const prevGCS = global.getComputedStyle;
    global.getComputedStyle = (el) => ({
      overflowY: clipSet.has(el) ? 'clip' : 'visible',
      overflowX: 'visible',
      position: el.dataset?.pos || 'static',
      display: 'block',
      visibility: 'visible',
    });
    return { doc, restore: () => { global.getComputedStyle = prevGCS; } };
  }
  const rect = (top, bottom, left = 0, right = 100) => ({
    top, bottom, left, right, width: right - left, height: bottom - top,
  });
  const run = (html, rects, opts) => {
    const { doc, restore } = mount(html, rects, opts);
    try {
      return probeContentClipped(doc.querySelector('section'), IGNORED_CLIP_SELECTOR, 12, IGNORED_BEARER_SELECTOR);
    } finally { restore(); }
  };

  test('padding-only overflow is NOT a cut — the kpi case', () => {
    const r = run(
      '<section><p id="a">218</p><p id="b">Adults enrolled</p></section>',
      { section: rect(0, 1000), '#a': rect(100, 300), '#b': rect(300, 380) },
      { clipBoxes: ['section'] },
    );
    assert.equal(r.cut, false, 'no text crosses the clip line, so nothing was cut');
  });

  test('text past the clip line IS a cut, and it is named', () => {
    const r = run(
      '<section><p id="a">fine</p><p id="b">lost text</p></section>',
      { section: rect(0, 1000), '#a': rect(100, 300), '#b': rect(900, 1100) },
      { clipBoxes: ['section'] },
    );
    assert.equal(r.cut, true);
    assert.match(r.first, /lost text/);
  });

  test('WRAPPED prose is seen — the <br> blindness that shipped a silent PDF', () => {
    // marp-core's breaks:true turns a soft-wrapped paragraph into text + <br> + text.
    // The element walk skipped the <p> (it has children) and the <br>s (no text), so a
    // cell of ordinary prose reported zero bearers and answered "nothing was cut".
    const r = run(
      '<section><p id="a">first line<br>second line<br>third line</p></section>',
      { section: rect(0, 1000), '#a': rect(900, 1100) },
      { clipBoxes: ['section'] },
    );
    assert.equal(r.cut, true, 'a wrapped paragraph carrying <br> children must still be measured');
  });

  test('the tolerance is honored — a hair over the line is not a cut', () => {
    const r = run(
      '<section><p id="a">grazing</p></section>',
      { section: rect(0, 1000), '#a': rect(900, 1008) },
      { clipBoxes: ['section'] },
    );
    assert.equal(r.cut, false, '8px past a 12px tolerance must not fire');
  });

  test('the marker its own tab draws is never the evidence', () => {
    // `data-lattice-berth` is what makes it the MARKER'S tab. The class alone is
    // not enough any more: `html: true` lets an author type
    // `<div class="overflow-tab">` into a slide, and excluding that from the probes
    // would hand them a way to hide their own content from the register — the
    // author-reachable kill switch the two-list split in overflow-probe.js exists
    // to prevent. Only what fit-berth EMITTED is chrome.
    const r = run(
      '<section><div class="overflow-tab" data-lattice-berth id="a">Content clipped</div></section>',
      { section: rect(0, 1000), '#a': rect(980, 1040) },
      { clipBoxes: ['section'] },
    );
    assert.equal(r.cut, false, 'counting the tab would make the marker self-justifying');
  });

  test("…but an AUTHOR's div wearing the same class is content, and IS the evidence", () => {
    const r = run(
      '<section><div class="overflow-tab" id="a">CONFIDENTIAL — internal only</div></section>',
      { section: rect(0, 1000), '#a': rect(980, 1040) },
      { clipBoxes: ['section'] },
    );
    assert.equal(r.cut, true, 'an unmarked div is author content and must stay measurable');
  });

  test('a bounded content CELL is probed, not just the section', () => {
    const r = run(
      '<section><div class="cell-stage"><p id="a">cell text past the edge</p></div></section>',
      { section: rect(0, 1000), '.cell-stage': rect(0, 500), '#a': rect(480, 620) },
      { clipBoxes: ['.cell-stage'] },
    );
    assert.equal(r.cut, true, 'a clipping cell hides its overflow from the section');
  });

  test('a replaced element cut by the box counts, with no text involved', () => {
    const r = run(
      '<section><div class="cell-stage"><img id="a" alt=""></div></section>',
      { section: rect(0, 1000), '.cell-stage': rect(0, 500), '#a': rect(100, 900) },
      { clipBoxes: ['.cell-stage'] },
    );
    assert.equal(r.cut, true, 'a chart or image sliced in half loses plenty with no text in it');
  });

  test('CONTENT_CLIPPED_SRC is injectable — no script-terminating sequence', () => {
    // The REAL hazard for a source string embedded in a <script> element is a literal
    // `</script>` (or `<!--`), which ends the element early — the same hazard
    // lattice.js already escapes with \\x3C when it inlines the runtime.
    //
    // This test used to assert "no backtick, no dollar-brace" on the theory that either
    // would terminate the template literal the source is interpolated into. That theory
    // is wrong — interpolation is a runtime string operation — and the sibling sources
    // injected into the SAME literal disprove it outright: PROBE_SRC carries 52
    // backticks and has always worked. The old assertion certified nothing while
    // constraining how this function could be written.
    assert.equal(typeof CONTENT_CLIPPED_SRC, 'string');
    assert.ok(!/<\/script/i.test(CONTENT_CLIPPED_SRC), 'a literal </script> would end the injected element early');
    assert.ok(!CONTENT_CLIPPED_SRC.includes('<!--'), 'a literal <!-- would open a comment in the injected element');
  });
});

// ── #1299 / #1300 — the signal has to REACH every box that clips ──────────────
//
// A real DOM again, for the same reason the probeContentClipped suite uses one: the
// defects here are about which boxes get looked at, and an element fake that returns
// whatever the test hands it cannot express "the probe never found this box".
describe('overflow-probe: BLOCK-START shear, and the boxes an allowlist missed', () => {
  const { JSDOM } = require('jsdom');

  // Mount real nodes and stub only the geometry jsdom does not compute. `clipBoxes`
  // names the boxes whose computed overflow is non-visible; `scroll` supplies
  // scrollHeight/clientHeight for boxes that need them.
  function mount(html, rects, { clipBoxes = [], scroll = {}, pseudo = {}, textRects = {}, truncate = [], flex = [], wrap = [] } = {}) {
    const dom = new JSDOM('<!doctype html><body>' + html + '</body>');
    const { window } = dom;
    const doc = window.document;
    for (const [sel, r] of Object.entries(rects)) {
      for (const el of doc.querySelectorAll(sel)) el.__rect = r;
    }
    for (const [sel, d] of Object.entries(scroll)) {
      for (const el of doc.querySelectorAll(sel)) el.__scroll = d;
    }
    for (const [sel, r] of Object.entries(textRects)) {
      for (const el of doc.querySelectorAll(sel)) el.__textRect = r;
    }
    window.Element.prototype.getBoundingClientRect = function () {
      return this.__rect || { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
    };
    for (const prop of ['scrollHeight', 'clientHeight', 'scrollWidth', 'clientWidth']) {
      Object.defineProperty(window.Element.prototype, prop, {
        configurable: true,
        get() { return this.__scroll?.[prop] ?? 0; },
      });
    }
    Object.defineProperty(window.Element.prototype, 'offsetHeight', {
      configurable: true,
      get() { return this.__rect ? this.__rect.bottom - this.__rect.top : 0; },
    });
    // A text node's LINE BOX, which is not its parent's border box when the parent
    // clips it: a `white-space: nowrap` footer at `text-overflow: ellipsis` lays its
    // text out at full width and paints only the part that fits. `__textRect` models
    // that separately, which is the whole point of the footer case below.
    window.Range.prototype.getClientRects = function () {
      const host = this.startContainer.parentElement;
      const r = host?.__textRect || host?.__rect;
      return r ? [r] : [];
    };
    const clipSet = new Set(clipBoxes.flatMap((sel) => [...doc.querySelectorAll(sel)]));
    // A box that TRUNCATES ITS OWN LINE — the standard frame's footer cell, and every
    // `white-space: nowrap; overflow: hidden; text-overflow: ellipsis` label beside it.
    // It clips on BOTH axes (that is what `overflow: hidden` computes to), so it joins
    // `clipSet` as well: modelling only the `text-overflow` declaration would describe
    // a box CSS treats as non-truncating, and the probe reads all three properties.
    const truncSet = new Set(truncate.flatMap((sel) => [...doc.querySelectorAll(sel)]));
    // A box laid out as a FLEX container — `text-overflow` is inert on one, so the probe must
    // not exempt it however the three text properties read.
    const flexSet = new Set(flex.flatMap((sel) => [...doc.querySelectorAll(sel)]));
    // A box that DECLARES `text-overflow: ellipsis` but WRAPS. `white-space` was tied to
    // `truncate` here, so no fixture could reach the probe's `nowrap`/`pre` test and deleting it
    // survived the suite — a wrapping ellipsis box would then have been exempted from horizontal
    // `over` while really losing text. (HARD RULE #25 checker, final pass.)
    const wrapSet = new Set(wrap.flatMap((sel) => [...doc.querySelectorAll(sel)]));
    const prev = global.getComputedStyle;
    global.getComputedStyle = (el, pe) => {
      if (pe) return { content: pseudo[el.id] && pe === '::after' ? `"${pseudo[el.id]}"` : 'none' };
      const trunc = truncSet.has(el);
      return {
        overflowY: clipSet.has(el) || trunc ? 'clip' : 'visible',
        overflowX: trunc ? 'hidden' : 'visible',
        textOverflow: trunc ? 'ellipsis' : 'clip',
        whiteSpace: trunc && !wrapSet.has(el) ? 'nowrap' : 'normal',
        position: el.dataset?.pos || 'static',
        display: flexSet.has(el) ? 'flex' : 'block',
        visibility: 'visible',
      };
    };
    return { doc, restore: () => { global.getComputedStyle = prev; } };
  }
  const rect = (top, bottom, left = 0, right = 100) => ({
    top, bottom, left, right, width: right - left, height: bottom - top,
  });
  const withDom = (html, rects, opts, fn) => {
    const { doc, restore } = mount(html, rects, opts);
    try { return fn(doc.querySelector('section')); } finally { restore(); }
  };

  test('#1299 — content sheared off the BLOCK-START of a clipping panel is caught', () => {
    // The exact shape that shipped silently: `.panel-left` is
    // `justify-content: flex-end; overflow: hidden`, so an over-stuffed panel throws
    // its eyebrow and heading ABOVE its own top edge. Block-start overflow does not
    // grow scrollHeight, so every scroll-dims measure reads 0 — the section's fold
    // included. Only the rect walk can see it, and only if the box is probed at all.
    const html = '<section><div class="panel-left"><p id="eyebrow">Program review</p>'
      + '<h2 id="head">Quarterly review</h2></div><div class="panel-right"><p id="ok">fine</p></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.panel-left': rect(0, 700, 0, 486),
      '#eyebrow': rect(-882, -840, 40, 440),   // sheared clean off the top
      '#head': rect(-840, 700, 40, 440),
      '.panel-right': rect(0, 700, 486, 1280),
      '#ok': rect(40, 90, 520, 1240),
    };
    const scroll = {
      section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 },
      '.panel-left': { scrollHeight: 700, clientHeight: 700, scrollWidth: 486, clientWidth: 486 },
      '.panel-right': { scrollHeight: 700, clientHeight: 700, scrollWidth: 794, clientWidth: 794 },
    };
    const r = withDom(html, rects, { clipBoxes: ['.panel-left', '.panel-right'], scroll },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true, 'a sheared panel head must not read as fitting');
    assert.ok(r.scrollH >= 700 + 882, `the shear is measured at full size, got ${r.scrollH}`);
  });

  test('#1299 — the same shear in a box NOT on the allowlist is caught by discovery', () => {
    // The general defect behind #1299: the allowlist is silent by default, so the next
    // component to center a clipping box inherits the same silence. Discovery means the
    // box does not have to be remembered.
    const html = '<section><div class="qr-card"><p id="head">One scan connects the room</p></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.qr-card': rect(88, 612, 0, 1280),
      '#head': rect(65, 200, 40, 1240),        // 23px above the card's top — wifi's real shape
    };
    const scroll = {
      section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 },
      '.qr-card': { scrollHeight: 524, clientHeight: 524, scrollWidth: 1280, clientWidth: 1280 },
    };
    const r = withDom(html, rects, { clipBoxes: ['.qr-card'], scroll },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true, 'a clipping box nobody listed still has to be probed');
  });

  test('a DECORATIVE clip box still cannot manufacture overflow (doc §4c)', () => {
    // Discovery must not re-open the false positive the allowlist was protecting:
    // the split feature bleed clips a watermark that is MEANT to run past its box.
    const html = '<section><div class="split-feat-bleed"><div id="wm">7</div></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.split-feat-bleed': rect(0, 700, 0, 1280),
      '#wm': rect(-400, 900, -200, 600),        // deliberate bleed, all four edges
    };
    const scroll = { section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 } };
    const r = withDom(html, rects, { clipBoxes: ['.split-feat-bleed'], scroll },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, false, 'an intentional decorative bleed must never trip the ring');
  });

  test('a discovered box contributes GEOMETRY only — scroll dims never grow `over`', () => {
    // The `.chart-body` phantom: a container-responsive figure wrapper steadily reports
    // ~43 hidden px on a page that plainly fits. Counting that produced a false
    // "⚠ OVERFLOW … CLIPPED" AND fed resplitDoc, cutting a fitting slide into half-empty
    // pages. A discovered box is trusted for rect spill and nothing else — but it is
    // still flagged `clipSuspect`, so the content probe gets to adjudicate.
    const html = '<section><div class="chart-body"><svg id="fig"></svg></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.chart-body': rect(50, 650, 40, 1240),
      '#fig': rect(50, 650, 40, 1240),           // the figure fits its box exactly
    };
    const scroll = {
      section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 },
      '.chart-body': { scrollHeight: 643, clientHeight: 600, scrollWidth: 1200, clientWidth: 1200 },
    };
    const r = withDom(html, rects, { clipBoxes: ['.chart-body'], scroll },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, false, '43 phantom px must not reach autosplit or the author ring');
    assert.equal(r.clipSuspect, true, '…but it IS worth a content walk to find out');
  });

  test('#2138 — an ellipsized footer carrying an inline element does not make the SLIDE `over`', () => {
    // The shipped defect, in its measured shape. `.cell-footer > footer` is single-line
    // chrome (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis`). With a
    // plain text footer discovery never sees it — no element children, nothing for
    // `flowedSpill` to measure. Put ONE inline element in it — a `<code>` from a
    // backticked word — and that element's rect sits past the footer's right edge, so
    // the discovered-box loop read 2886px of geometric spill and the section came back
    // `over: true` with `vOver: false` and `overCells: []`.
    //
    // Measured on `lib/components/statement/split-panel/split-panel.gallery.md` at
    // `size: portrait`, where the `_footer:` values are generated from the manifest's
    // variant summaries and carry `` `proof` `` in backticks: 30 of 71 pages read
    // `over`, 28 of them for this reason alone.
    const html = '<section class="form"><div class="cell-stage"><p id="body">fits</p></div>'
      + '<div class="cell-footer"><footer id="ft">cat-1 · <code id="c">proof</code> — pins this slide</footer></div></section>';
    const rects = {
      section: rect(0, 1347, 0, 1080),
      '.cell-stage': rect(0, 1280, 0, 1080),
      '#body': rect(40, 90, 40, 1040),
      '.cell-footer': rect(1280, 1347, 0, 1080),
      '#ft': rect(1300, 1340, 25, 839),
      '#c': rect(1300, 1340, 3200, 3725),        // laid out at full nowrap width, way past the box
    };
    const scroll = {
      section: { scrollHeight: 1347, clientHeight: 1347, scrollWidth: 1080, clientWidth: 1080 },
      '#ft': { scrollHeight: 40, clientHeight: 40, scrollWidth: 3857, clientWidth: 40 },
    };
    const r = withDom(html, rects, { scroll, truncate: ['#ft'] },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, false, 'a slide whose body fits must not read `over` because a footer word is in backticks');
    assert.equal(r.vOver, false);
    // …and the ellipsis is STILL reported. `clipSuspect` is what buys the content walk,
    // and `probeContentClipped` classifies the cut `chromeOnly` — see the footer-band
    // test below, which this exemption deliberately does not touch. The channel that
    // tells an author their confidentiality line was truncated stays open; the one that
    // splits the slide in half closes.
    assert.equal(r.clipSuspect, true, 'the truncation is still worth adjudicating');
  });

  test('#2138 — a truncating box still reports VERTICAL spill, which it does not handle', () => {
    // The exemption is one axis wide on purpose. `text-overflow` says nothing about
    // height: a nowrap ellipsis box whose children spill BELOW it is overflowing in an
    // axis the ellipsis mechanism cannot absorb, and that is a real cut.
    const html = '<section class="form"><div class="cell-footer">'
      + '<footer id="ft"><span id="a">one</span><span id="b">two</span></footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
      '#a': rect(650, 690, 40, 300),
      '#b': rect(650, 990, 300, 600),            // 300px BELOW the footer's bottom edge
    };
    const scroll = { section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 } };
    const r = withDom(html, rects, { scroll, truncate: ['#ft'] },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true, 'vertical spill out of a truncating box is not the ellipsis working');
    assert.equal(r.vOver, true);
  });

  test('#2138 — a FLEX container is not exempt: `text-overflow` does nothing there', () => {
    // `text-overflow` acts on a block container's own inline formatting context, so it is inert on
    // a flex or grid container — this repo's own CSS says so twice. Measured in Chrome 131: a
    // block container ellipsizes, a flex container hard-clips mid-glyph with no ellipsis at all.
    // Exempting those from `over` would trade a false positive for a silent content loss.
    const html = '<section class="form"><div class="cell-footer">'
      + '<footer id="ft"><span id="a">one</span></footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
      '#a': rect(650, 690, 900, 1400),           // 760px past the box's right edge
    };
    const scroll = { section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 } };
    const r = withDom(html, rects, { scroll, truncate: ['#ft'], flex: ['#ft'] },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true, 'a flex container cannot ellipsize, so its spill is real loss');
  });

  test('#2138 — a WRAPPING box is not exempt: `text-overflow` is inert without `nowrap`', () => {
    // `text-overflow` acts at a line box's inline END, and a wrapping box never reaches one — it
    // starts a new line instead, and what runs past the box's bottom is hard-clipped with no
    // ellipsis. So the declaration alone is not the exemption; the probe reads `white-space` too.
    // Nothing pinned that: the harness tied `whiteSpace` to the truncate set, so no fixture could
    // ever reach the test, and deleting `if (ws !== 'nowrap' && ws !== 'pre') return false;`
    // passed the whole suite. Same box, same three-property shape, one value different.
    const html = '<section class="form"><div class="cell-footer">'
      + '<footer id="ft"><span id="a">one</span></footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
      '#a': rect(650, 690, 900, 1400),           // 760px past the box's right edge
    };
    const scroll = { section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 } };
    const r = withDom(html, rects, { scroll, truncate: ['#ft'], wrap: ['#ft'] },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true, 'a wrapping box cannot ellipsize, so its spill is real loss');
    // …and the identical box at `nowrap` IS exempt, so the arm pins the property rather than
    // the fixture.
    const ok = withDom(html, rects, { scroll, truncate: ['#ft'] },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(ok.over, false, 'the nowrap control must still be exempt');
  });

  test('#2138 — a NON-truncating clip box still contributes its horizontal spill', () => {
    // The exemption keys on the three properties that make `text-overflow` actually
    // fire, not on "is this a footer". A box that clips horizontally WITHOUT ellipsizing
    // is silently cutting text off, and must still raise `over` — the same box shape,
    // one declaration different, the opposite verdict.
    const html = '<section class="form"><div class="cell-footer">'
      + '<footer id="ft"><code id="c">proof</code></footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
      '#c': rect(650, 690, 900, 1400),           // 760px past the footer's right edge
    };
    const scroll = { section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 } };
    const r = withDom(html, rects, { scroll, clipBoxes: ['#ft'] },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true, 'a clip box with no ellipsis is losing text, not formatting it');
  });

  test('#1300 — a cut in a box the allowlist never named is found by the content probe', () => {
    // The live corpus instance: premise.gallery.md p3 ellipses 65px — 34% — off the
    // label "Advanced beginner" inside a `<strong>` at `white-space: nowrap;
    // text-overflow: ellipsis`, with ZERO geometric spill anywhere. No measure the
    // geometry probe owns can see it; the content probe can, once it stops taking an
    // allowlist. (An earlier version of this test used a docked `footer`; the fixture
    // moved to the instance that actually reproduces on the corpus, which is a better
    // test regardless of what the footer band's policy happens to be this week.)
    const html = '<section><div class="cell-stage"><p id="body">fits</p>'
      + '<strong id="lab">Advanced beginner practitioner</strong></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 700, 0, 1280),
      '#body': rect(40, 90, 40, 1240),
      '#lab': rect(200, 240, 40, 166),          // the BOX, 126 wide
    };
    // …and the TEXT laid out at its full nowrap width, 65px past the box that clips it.
    const textRects = { '#lab': rect(200, 240, 40, 231) };
    const r = withDom(html, rects, { clipBoxes: ['#lab'], textRects },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL));
    assert.equal(r.cut, true, 'an ellipsed label loses real text and nothing was watching');
    assert.match(r.first, /Advanced beginner/);
  });

  test('the Form FOOTER BAND is NOT exempt — the doc that priced its loss asked to be told', () => {
    // An exemption for `section.form > .cell-footer > footer` shipped here for two
    // commits and was taken back out. The case for it: 2026-07-27-footer-band-allocation.md
    // §"What it costs, accepted deliberately" measures the ellipsed tail and takes it,
    // so re-reporting it is a dated decision shouted at — 11 of this channel's first 13
    // corpus hits.
    // The case against it, which won: that doc does not ask for silence. It says
    // "anyone whose footer is legally operative should keep it short enough to fit, and
    // THAT IS NOT ENFORCED OR WARNED ABOUT", then names the fix — option (d), "route
    // over-subscription into the existing alarm so the author is told … the only option
    // that closes the CLASS rather than an instance". This probe IS option (d), so
    // carving the footer out of it would ship the mechanism with its motivating case
    // excluded. "Cry wolf" governs FALSE positives; a deleted confidentiality line is
    // a true one. The corpus noise was answered by shortening our own decks' footers.
    const html = '<section class="form"><div class="cell-stage"><p id="body">fits</p></div>'
      + '<div class="cell-footer"><footer id="ft">A confidentiality line long enough to be truncated</footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 640, 0, 1280),
      '#body': rect(40, 90, 40, 1240),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
    };
    const textRects = { '#ft': rect(650, 690, 40, 900) };
    const r = withDom(html, rects, { clipBoxes: ['footer'], textRects },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL));
    assert.equal(r.cut, true, 'an ellipsed confidentiality line is deleted text — the author must be told');
    assert.match(r.first, /confidentiality line/);
  });

  test('a bearer under an OUT-OF-FLOW ancestor is not cut by a static clip box', () => {
    // A docked `<footer>` is `position: absolute`; the `<code>` inside it is `static`,
    // so `skipped()` — which read only the bearer's own position — let it through while
    // its parent had already escaped the panel that "clips" it. Measured on split-panel's
    // own gallery: pages 11-18 each reported cut:true for a `<code>` sitting 461px left
    // of `.panel-right`, with nothing cut. Eight phantoms in one shipped gallery.
    // CSS's own rule decides it: an absolutely-positioned element is clipped by an
    // ancestor only if that ancestor is its containing block, i.e. is itself positioned.
    const html = '<section><div class="panel-right">'
      + '<footer id="dock" data-pos="absolute"><code id="c">proof</code></footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.panel-right': rect(0, 700, 550, 1280),
      '#dock': rect(660, 690, 30, 1200),        // docked across the whole slide
      '#c': rect(665, 688, 89, 146),            // 461px LEFT of .panel-right
    };
    const r = withDom(html, rects, { clipBoxes: ['.panel-right'] },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL));
    assert.equal(r.cut, false, 'a static clip box does not clip an out-of-flow descendant');
  });

  test('#1300 — an invisible a11y mirror is not a bearer (KaTeX)', () => {
    // `.katex-mathml` is position:absolute inside a 1x1px clip box, but its inner text
    // sits under a `static` parent — so a 955px Range rect qualified as a cut bearer.
    // 23 such boxes across the corpus, every one a phantom. Harmless only while the old
    // gate kept this probe off math slides; loosening that gate without this fix would
    // have pilled every math slide in the repo.
    // As the engine renders it: the host's marker around the formula (lib/plugins/host.js `markOutput`, #3666 S6).
    const html = '<section><span data-lattice-inline="math"><span class="katex"><span class="katex-mathml"><math><mi id="m">y</mi></math></span>'
      + '<span class="katex-html" id="vis">y</span></span></span></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.katex-mathml': rect(0, 1, 0, 1),
      '#m': rect(-400, 555, 0, 900),            // the phantom 955px rect
      '#vis': rect(300, 340, 600, 680),
    };
    const r = withDom(html, rects, { clipBoxes: ['section', '.katex-mathml'] },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR));
    assert.equal(r.cut, false, 'an accessibility mirror is not content a reader can lose');
  });

  test('math output mathml: the <math> holder IS the visible formula, so a clip of it is a loss (card grader on 468c4f7, D1)', () => {
    // As the engine renders mathOutput: 'mathml' — no hidden copy, no sibling.
    const html = '<section><p>Text <span data-lattice-inline="math"><span class="katex" id="k"><math><mi id="m">y</mi></math></span></span></p></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '#k': rect(300, 340, 600, 640),
      '#m': rect(300, 340, 600, 700),            // the glyph runs 60px past its box
    };
    const r = withDom(html, rects, { clipBoxes: ['section', '#k'] },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR));
    assert.equal(r.cut, true, 'the visible formula was clipped and must be reported');
  });

  test('#1300 — PSEUDO-ELEMENT author content counts as a bearer', () => {
    // `bearers()` walked SHOW_TEXT nodes and replaced elements; generated content is
    // neither, and a TreeWalker over a box whose only content is `::after { content:
    // attr(data-x) }` returns zero nodes and zero rects (measured, Chromium 131). Real
    // author copy rides on these — matrix-grid's axis labels, the --insight-label /
    // --stamp-label / --step-prefix families — so "no text node" was reading as
    // "nothing to lose" for exactly the labels most likely to be squeezed.
    const html = '<section><div class="cell-stage"><div id="axis" data-row-axis="Likelihood"></div></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 700, 0, 300),
      '#axis': rect(100, 140, 10, 290),
    };
    const scroll = { '#axis': { scrollWidth: 460, clientWidth: 280, scrollHeight: 40, clientHeight: 40 } };
    const r = withDom(html, rects, { clipBoxes: ['.cell-stage'], scroll, pseudo: { axis: 'Likelihood' } },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL));
    assert.equal(r.cut, true, 'a nowrap axis label pushed past its gutter is lost content');
    assert.match(r.first, /Likelihood/);
  });

  test('a CHILDLESS clipping box still raises clipSuspect — ellipsis and line-clamp', () => {
    // The guard `if (!el.children?.length) continue` is a flowedSpill optimization, and
    // putting it at the TOP of the discovery loop quietly made it a clipSuspect filter
    // too. That gutted the feature: `text-overflow: ellipsis` and `-webkit-line-clamp`
    // are the two cases this change set names by hand, and both normally sit on a box
    // whose only content is a TEXT NODE — no element children. They were skipped before
    // they could raise suspicion, so `probeContentClipped` was never invoked and the
    // slide stayed silent, while calling the content probe directly returned cut:true.
    // Reproduced by the HARD RULE #25 checker on premise.gallery.md p3, which ellipses
    // 65px (34%) off "Advanced beginner". Scroll dims are the RIGHT measure here and the
    // wrong one for `over`: they see a formatter-truncated line no rect crosses.
    const html = '<section><div class="cell-stage">'
      + '<strong id="lab">Advanced beginner</strong></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 700, 0, 1280),
      '#lab': rect(100, 140, 40, 166),   // the BOX, 126 wide
    };
    const scroll = {
      section: { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 },
      '.cell-stage': { scrollHeight: 700, clientHeight: 700, scrollWidth: 1280, clientWidth: 1280 },
      '#lab': { scrollWidth: 191, clientWidth: 126, scrollHeight: 40, clientHeight: 40 }, // 65px ellipsed
    };
    const r = withDom(html, rects, { clipBoxes: ['#lab'], scroll },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, false, 'a formatter truncation crosses no box edge — `over` must stay geometric');
    assert.equal(r.clipSuspect, true, 'but it MUST be worth a content walk, or the ellipsis case is unreachable');
  });

  test('a footer-only cut is DETECTED but flagged chromeOnly — detection is general, treatment is not', () => {
    // The reader pill lives at the bottom-center of the slide, which IS the footer band.
    // Once detection widened to cuts with no overflow, one ordinary `footer:` in front
    // matter put an opaque capsule across the confidentiality line it was reporting, on
    // EVERY page. Both HARD RULE #25 lenses found it independently by rasterizing a
    // committed golden. The answer is not to stop detecting -- the doc that prices the
    // footer's ellipsis asks in the same breath to be TOLD about it -- but to stop
    // SHOWING it to the one party who can do nothing about it. `cut` stays true (stderr,
    // the author tab and the corpus ratchet all read it); `chromeOnly` is what the reader
    // treatment consults.
    const html = '<section class="form"><div class="cell-stage"><p id="body">fits</p></div>'
      + '<div class="cell-footer"><footer id="ft">A confidentiality line long enough to be truncated</footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 640, 0, 1280),
      '#body': rect(40, 90, 40, 1240),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
    };
    const textRects = { '#ft': rect(650, 690, 40, 900) };
    const r = withDom(html, rects, { clipBoxes: ['footer'], textRects },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR));
    assert.equal(r.cut, true, 'the author must still be told the footer lost its tail');
    assert.equal(r.chromeOnly, true, '...and the reader must not be shown a pill over it');
    assert.match(r.first, /confidentiality line/);
  });

  test('a REAL cut alongside a footer cut is not chromeOnly — one non-chrome loss is enough', () => {
    // The flag is "EVERY cut is chrome", not "some cut is chrome". A slide that ellipses
    // its footer AND slices a label must still reach the reader, or the footer would
    // become a way to suppress the pill for the rest of the slide.
    const html = '<section class="form"><div class="cell-stage"><strong id="lab">Advanced beginner practitioner</strong></div>'
      + '<div class="cell-footer"><footer id="ft">A confidentiality line long enough to be truncated</footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 640, 0, 1280),
      '#lab': rect(200, 240, 40, 166),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
    };
    const textRects = { '#lab': rect(200, 240, 40, 231), '#ft': rect(650, 690, 40, 900) };
    const r = withDom(html, rects, { clipBoxes: ['footer', '#lab'], textRects },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR));
    assert.equal(r.cut, true);
    assert.equal(r.chromeOnly, false, 'a non-chrome cut anywhere on the slide wins');
    assert.match(r.first, /Advanced beginner/);
  });

  test('a NESTED out-of-flow bearer is not cut by a static box above its containing block', () => {
    // The escape used to be cleared by an `else if`, so when the containing-block
    // establisher was ITSELF out of flow its own escape never started, and every static
    // clipping ancestor above it was applied to a bearer they do not clip. The one-level
    // shape stayed correct, which is exactly what hid it. Verified in Chromium before the
    // fix: this DOM reported `cut: true` on text that is fully visible.
    const html = '<section><div id="d" data-pos="static"><div id="g" data-pos="absolute">'
      + '<div id="c" data-pos="absolute"><span id="t">ESCAPED TEXT</span></div></div></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '#d': rect(0, 20, 0, 1280),         // static, clips, only 20px tall
      '#g': rect(0, 400, 0, 1280),
      '#c': rect(100, 140, 40, 400),
      '#t': rect(100, 140, 40, 400),      // fully inside #c and #g, far below #d
    };
    const r = withDom(html, rects, { clipBoxes: ['#d'] },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR));
    assert.equal(r.cut, false, "#d does not clip a bearer whose containing block escaped it");
  });

  test('IGNORED_CLIP_SELECTOR does NOT carry the footer BAND — closest() takes its subtree', () => {
    // The band was in this list for one commit, and `closest()` silenced its whole
    // subtree — every loss under it, on every axis, at every marker level. The footer
    // has no exemption at all now (see above), but the shape of the mistake is what
    // this pins: a subtree exclusion is the bluntest instrument in the file, and it
    // reached far past the one truncation anyone had argued for.
    assert.ok(!IGNORED_CLIP_SELECTOR.includes('cell-footer'),
      'a subtree exclusion silences far more than the case that motivated it');
  });

  test('the footer band reports a VERTICAL slice and a lost IMAGE, not just the tail', () => {
    // Even under the (now removed) tail exemption these had to report: the dated doc
    // prices the ellipsed TAIL and says nothing about a mark sliced through the middle
    // by `height: 1.6em; overflow: hidden`, nor about an 80px logo passed through
    // `footer:` raw HTML. Both were silent for one commit, at every marker level.
    const html = '<section class="form"><div class="cell-stage"><p id="body">fits</p></div>'
      + '<div class="cell-footer"><footer id="ft"><img id="logo" alt=""></footer></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 640, 0, 1280),
      '#body': rect(40, 90, 40, 1240),
      '.cell-footer': rect(640, 700, 0, 1280),
      '#ft': rect(650, 690, 40, 640),
      '#logo': rect(650, 730, 40, 120),        // 40px BELOW the band — sliced
    };
    const r = withDom(html, rects, { clipBoxes: ['footer'] },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL));
    assert.equal(r.cut, true, 'a vertical slice of a replaced element in the band is not the priced loss');
  });

  test('a STATIC clip box ABOVE the containing block still clips an out-of-flow bearer', () => {
    // The escape ends at the containing block: above it, the containing block is itself
    // in flow, so ordinary ancestors clip again. The first cut never cleared the flag and
    // skipped every `static` clip box for the rest of the climb — and `.cell-stage`, this
    // engine's primary content cell, is exactly `position: static; overflow: clip`.
    // Verified in Chromium: an abspos box inside a relative parent inside a static
    // `overflow:hidden` grandparent IS clipped by the grandparent.
    const html = '<section><div class="cell-stage"><div id="card" data-pos="relative">'
      + '<div id="dock" data-pos="absolute"><span id="txt">CUT AWAY</span></div></div></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 700, 64, 1216),   // STATIC, clips
      '#card': rect(100, 300, 100, 600),
      '#dock': rect(120, 160, 6, 400),
      '#txt': rect(120, 160, 6, 55),           // 58px LEFT of the stage's content edge
    };
    const r = withDom(html, rects, { clipBoxes: ['.cell-stage'] },
      (s) => probeContentClipped(s, IGNORED_CLIP_SELECTOR, TOL));
    assert.equal(r.cut, true, 'the escape must END at the containing block, not run to the section');
  });

  test('IGNORED_CLIP_SELECTOR does NOT carry a bare [aria-hidden] — it silences both ways', () => {
    // `html: true` means a deck author can wrap a slide in `<div aria-hidden="true">`
    // and turn off the ring, the pill, the console line and autosplit for that subtree.
    // And this engine puts `aria-hidden` on elements carrying VISIBLE author text
    // (journey's actor dots), which could then never be reported as cut. "Hidden from
    // assistive technology" is not "not content a sighted reader can lose".
    assert.ok(!IGNORED_CLIP_SELECTOR.includes('aria-hidden'),
      'name the specific decorative elements, not the ARIA attribute');
  });

  test('one set, two matchers — the entries were never what should have been split', () => {
    for (const sel of ['div.split-feat-bleed', 'div.watermark', 'div.image-scrim',
      '[data-lattice-inline] span:has(> math):not(:only-child)', '.overflow-tab']) {
      assert.ok(IGNORED_CLIP_SELECTOR.includes(sel), `${sel} must stay excluded as a clip box`);
      assert.ok(IGNORED_BEARER_SELECTOR.includes(sel), `${sel} must stay excluded as a bearer`);
    }
    // A first cut split the ENTRIES instead of the SEMANTICS and dropped the KaTeX mirror
    // from the box side. Its 1x1px `overflow:hidden` box went straight back into discovery
    // and 13 math gallery slides flipped to `over: true` on the corpus sweep — the exact
    // phantom the exclusion exists for. Caught by the ratchet, not by a unit test, which
    // is why this one exists.
    assert.equal(IGNORED_BEARER_SELECTOR, IGNORED_CLIP_SELECTOR,
      'the two lists are the same SET; only the matcher differs (matches() vs closest())');
  });

  test('THE KILL SWITCH IS CLOSED — the box list is matched with matches(), never closest()', () => {
    // One class anywhere in a slide used to switch off discovery in BOTH probes, and with
    // `over` forced false, autosplit with them: `_class: content image-scrim`, or a
    // hand-typed `<div class="tile-watermark">`, both legal because the engine sets
    // `html: true`. Measured on a real export -- the same ellipsed <strong> reported a cut
    // on a plain slide and nothing at all on the same slide carrying `image-scrim`.
    // "This box's clip is decorative" is a fact about ONE BOX, so it needs no subtree
    // reach; without the reach the class cannot silence anything but the element carrying
    // it. (HARD RULE #25 red team, round 3.)
    const src = require('node:fs').readFileSync(
      require('node:path').join(__dirname, '..', '..', '..', 'lib', 'core', 'overflow-probe.js'), 'utf8');
    assert.match(src, /el\.matches\(ignoreSelector\)/,
      'the box list must be tested with matches() on the box');
    assert.ok(!/closest\(ignoreSelector\)/.test(src),
      'no closest() against the BOX list — that reach is the kill switch');
    assert.match(src, /el !== s && ignoreSelector/,
      'and the SECTION is never excluded by it — the outermost boundary is not negotiable');
  });

  test('a decorative class on an ANCESTOR no longer blinds the GEOMETRY probe', () => {
    // The attack, as a unit. A wrapper carrying a decorative class, and a real clipping
    // cell below it hiding 200px of content. With `closest()` on the box side the whole
    // subtree dropped out of DISCOVERY, so `over` went false — and `over` is what drives
    // the ring, the export warning and AUTOSPLIT. That is the part of the kill switch
    // that had to close, and it is closed by the matcher, not by the list.
    const html = '<section><div class="image-scrim"><div class="cell-stage">'
      + '<p id="a">cut text</p></div></div></section>';
    const rects = {
      section: rect(0, 700, 0, 1280),
      '.image-scrim': rect(0, 700, 0, 1280),
      '.cell-stage': rect(0, 500, 0, 1280),
      '#a': rect(480, 700, 40, 400),
    };
    const scroll = { '.cell-stage': { scrollHeight: 700, clientHeight: 500 } };
    const r = withDom(html, rects, { clipBoxes: ['.cell-stage'], scroll },
      (s) => probeSectionOverflow(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR));
    assert.equal(r.over, true,
      'a decorative wrapper must not switch off discovery — that took autosplit with it');
  });

  test('IGNORED_CLIP_SELECTOR never names a UNIVERSAL VARIANT class — closest() takes the subtree', () => {
    // Both probes exclude with `closest()`, so an entry that can land on a SECTION
    // blinds the whole slide. A bare `.watermark` did exactly that: `watermark` is a
    // universal variant (`section.content.confidential.watermark`,
    // `section.split-panel.watermark`), and 6 slides plus all 141 elements inside them
    // dropped out of BOTH probes — the blindness this module exists to remove,
    // reintroduced by the list meant to make it precise.
    const variantClasses = ['watermark', 'dark', 'accent', 'compact', 'silent', 'title', 'closing'];
    for (const cls of variantClasses) {
      for (const part of IGNORED_CLIP_SELECTOR.split(',').map((x) => x.trim())) {
        assert.notEqual(part, `.${cls}`,
          `"${part}" is a universal variant that can sit on a <section>; name the ELEMENT (e.g. div.${cls})`);
      }
    }
  });

  test('CLIP_CELL_SELECTOR carries .panel-left — the omission that WAS #1299', () => {
    assert.match(CLIP_CELL_SELECTOR, /\.panel-left/);
  });

  test('both injected watchers pass the ignore selector — a missing arg is a silent regression', () => {
    // Both probes take it as an argument (they are .toString()-injected, so they cannot
    // reach a module constant). An omitted argument is not a crash — it is a probe that
    // silently counts the watermark and the KaTeX mirror. Nothing else would catch it.
    const fs = require('node:fs');
    const path = require('node:path');
    const root = path.join(__dirname, '..', '..', '..');
    for (const f of ['lattice.js', path.join('lib', 'runtime', 'index.js')]) {
      const src = fs.readFileSync(path.join(root, f), 'utf8');
      assert.match(src, /probeSectionOverflow\(s, CLIP_CELL_SELECTOR, TOL, IGNORED_CLIP_SELECTOR\)/,
        `${f} must pass IGNORED_CLIP_SELECTOR to the geometry probe`);
      assert.match(src, /probeContentClipped\(s, IGNORED_CLIP_SELECTOR, TOL, IGNORED_BEARER_SELECTOR\)/,
        `${f} must pass BOTH lists to the content probe — the bearer list excludes the a11y mirror`);
    }
  });
});

describe('overflow-probe: probeLabelOverprint — a painted label printed across a mark', () => {
  const { probeLabelOverprint, OVERPRINT_SRC } = require('../../../lib/core/overflow-probe.js');
  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  // A fake element: its rect, its text, the computed style the stub returns, and `closest`.
  const el = (r, { text = '', fill = 'rgb(0, 0, 0)', inDefs = false, fs = 0 } = {}) => ({
    textContent: text, __fill: fill, __fs: fs,
    getBoundingClientRect: () => r, getClientRects: () => [r],
    closest: () => (inDefs ? {} : null),
  });
  const fig = (texts, marks) => ({
    ...el(box(0, 0, 400, 300)),
    // The probe asks for DATA marks by role; the fake answers that query with `marks`, and pins
    // that the query names bar, point and sector and never a backdrop `region`.
    querySelectorAll: (sel) => {
      if (sel === 'text') return texts;
      assert.match(sel, /data-anima-role="bar"/);
      assert.doesNotMatch(sel, /region/);
      return marks;
    },
  });
  const section = (figs) => ({ querySelectorAll: (sel) => (sel.startsWith('.chart-body svg[viewBox]') ? figs : []) });
  const withStyle = (fn) => {
    const had = Object.hasOwn(globalThis, 'getComputedStyle');
    const prev = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (e) => ({ fill: e.__fill, fontSize: `${e.__fs}px`, fillOpacity: '1', opacity: '1', visibility: 'visible', display: 'inline' });
    try { return fn(); } finally {
      if (had) globalThis.getComputedStyle = prev; else delete globalThis.getComputedStyle;
    }
  };

  test('a label crossing a bar edge is an overprint; one wholly inside a bar is an in-mark label', () => {
    withStyle(() => {
      const bar = el(box(0, 20, 200, 10));
      const crossing = el(box(10, 14, 80, 10), { text: 'Ready signal scored' });
      const inside = el(box(120, 21, 40, 8), { text: '42%' });
      const clear = el(box(10, 0, 80, 10), { text: 'Clear concise board' });
      assert.deepEqual(probeLabelOverprint(section([fig([crossing, inside, clear], [bar])]), 1),
        { count: 1, figures: 1, first: 'Ready signal scored' });
      assert.deepEqual(probeLabelOverprint(section([fig([inside, clear], [bar])]), 1),
        { count: 0, figures: 0, first: '' }, 'judged and clean is 0, never null');
    });
  });

  test('a small mark wholly under a label IS an overprint (a dot printed under a name)', () => {
    withStyle(() => {
      const dot = el(box(40, 16, 4, 4));
      const name = el(box(10, 10, 80, 16), { text: 'Services' });
      assert.equal(probeLabelOverprint(section([fig([name], [dot])]), 1).count, 1);
    });
  });

  test('a color-mix wash (computed as oklab(… / a)) is a wash, not a mark', () => {
    withStyle(() => {
      const label = el(box(10, 14, 80, 10), { text: 'Label' });
      const wash = el(box(0, 20, 200, 10), { fill: 'oklab(0.628 0.225 0.126 / 0.42)' });
      const solid = el(box(0, 20, 200, 10), { fill: 'oklab(0.628 0.225 0.126 / 0.9)' });
      assert.equal(probeLabelOverprint(section([fig([label], [wash])]), 1).count, 0);
      assert.equal(probeLabelOverprint(section([fig([label], [solid])]), 1).count, 1);
    });
  });

  test('touching is not overprinting: overlap must pass the tolerance on BOTH axes', () => {
    withStyle(() => {
      const bar = el(box(0, 20, 200, 10));
      const grazes = el(box(10, 11, 80, 9.5), { text: 'grazes' });
      assert.equal(probeLabelOverprint(section([fig([grazes], [bar])]), 1).count, 0);
    });
  });

  test('only the GLYPH band counts: a mark in the air above the capitals is not an overprint', () => {
    withStyle(() => {
      // A 20px label (font box 25px tall): its glyphs run from 6px (cap top, 0.3em) down to 20px
      // (baseline, 0.25em up from the bottom). Measured: a scatter dot 4px into the top of a
      // name's box printed nothing; a bullet bar 13–16px down struck through its letters.
      const label = () => el(box(10, 100, 120, 25), { text: 'Then ranked by', fs: 20 });
      const dotAbove = el(box(20, 88, 18, 16));
      const barThrough = el(box(0, 113, 200, 3));
      const underBaseline = el(box(0, 121, 200, 3));
      assert.equal(probeLabelOverprint(section([fig([label()], [dotAbove])]), 1).count, 0, 'air above the caps');
      assert.equal(probeLabelOverprint(section([fig([label()], [underBaseline])]), 1).count, 0, 'the descender zone');
      assert.equal(probeLabelOverprint(section([fig([label()], [barThrough])]), 1).count, 1, 'through the letters');
    });
  });

  test('a word turned a quarter is trimmed sideways, not vertically', () => {
    withStyle(() => {
      // A vertical word (font box 25px wide, 20px em) beside an upright one, its air overlapping it.
      const upright = el(box(0, 100, 60, 25), { text: 'compaction', fs: 20 });
      const vertical = { ...el(box(56, 60, 25, 100), { text: 'sharding', fs: 20 }), getAttribute: () => 'rotate(90 60 100)' };
      assert.equal(probeLabelOverprint(section([fig([upright, vertical], [])]), 1).count, 0);
    });
  });

  test('unfilled shapes, translucent washes and <defs> content are not marks', () => {
    withStyle(() => {
      const label = el(box(10, 14, 80, 10), { text: 'Label' });
      const unfilled = el(box(0, 20, 200, 10), { fill: 'none' });
      const clear = el(box(0, 20, 200, 10), { fill: 'rgba(0, 0, 0, 0)' });
      const wash = el(box(0, 20, 200, 10), { fill: 'rgba(40, 90, 160, 0.18)' });
      const inDefs = el(box(0, 20, 200, 10), { inDefs: true });
      assert.equal(probeLabelOverprint(section([fig([label], [unfilled, clear, wash, inDefs])]), 1).count, 0,
        'none of them is a mark to print across');
    });
  });

  test('a slide with no figure, or a figure with no labels, is not judged', () => {
    withStyle(() => {
      assert.equal(probeLabelOverprint(section([]), 1), null);
      assert.equal(probeLabelOverprint(section([fig([], [el(box(0, 0, 10, 10))])]), 1), null);
    });
  });

  test('two labels printed over each other are an overprint; a same-place halo copy is not', () => {
    withStyle(() => {
      const a = el(box(10, 10, 80, 10), { text: 'Weekly across teams' });
      const b = el(box(40, 14, 80, 10), { text: 'Then ranked by' });
      // A small index set hard against its name (0.4em across, at a 10px em) is not.
      const name = el(box(200, 10, 60, 12.5), { text: 'Closed', fs: 10 });
      const idx = el(box(256, 10, 12, 12.5), { text: '10', fs: 10 });
      assert.equal(probeLabelOverprint(section([fig([name, idx], [])]), 1).count, 0, 'an index against its name');
      const r = probeLabelOverprint(section([fig([a, b], [])]), 1);
      assert.equal(r.count, 2, 'each label of the pair counts');
      const halo = el(box(10, 10, 80, 10), { text: 'Weekly across teams' });
      assert.equal(probeLabelOverprint(section([fig([a, halo], [])]), 1).count, 0);
    });
  });

  test('OVERPRINT_SRC re-inflates and behaves identically (it is injected as a string)', () => {
    withStyle(() => {
      const fn = new Function(`return (${OVERPRINT_SRC})`)();
      const s = section([fig([el(box(10, 14, 80, 10), { text: 'x' })], [el(box(0, 20, 200, 10))])]);
      assert.deepEqual(fn(s, 1), probeLabelOverprint(s, 1));
    });
  });
});
