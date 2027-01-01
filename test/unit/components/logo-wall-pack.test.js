// logo-wall's equal-weight sizing (lib/core/logo-wall-pack.js): the plan,
// the CLI's string stamp, and the constants it shares with logo-wall.styles.css.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { planWall, stampWall, aspectOfMarkHtml, stageShare, captionShare, EYEBROW, LOGO_BAND, SP_2XL, SP_XL, LOGO_COLS, MIN_AREA_SHARE, COMPACT_SPACING } = require('../../../lib/core/logo-wall-pack');
const { familyFor, canvasScaleFor } = require('../../../lib/adaptive/families');

const CSS = fs.readFileSync(path.join(__dirname, '../../../lib/layouts/inventory/logo-wall/logo-wall.styles.css'), 'utf8');
const areas = (plan) => plan.result.rects.map((r) => r.w * r.h);

test('the band and column counts are the ones the stylesheet uses', () => {
  const block = (sel) => {
    const at = CSS.indexOf(`${sel} {`);
    assert.ok(at !== -1, sel);
    return CSS.slice(at, CSS.indexOf('}', at));
  };
  const base = block('section.logo-wall > .cell-stage');
  const dense = block('section.logo-wall.dense > .cell-stage');
  assert.equal(Number(/--logo-cell-h:\s*([\d.]+)cqi/.exec(base)[1]) / 100, LOGO_BAND.default);
  assert.equal(Number(/--logo-cell-h:\s*([\d.]+)cqi/.exec(dense)[1]) / 100, LOGO_BAND.dense);
  assert.equal(Number(/--logo-cols:\s*(\d+)/.exec(base)[1]), LOGO_COLS.default);
  assert.equal(Number(/--logo-cols:\s*(\d+)/.exec(dense)[1]), LOGO_COLS.dense);
  // The gaps are the 16:9 values of the tokens: --sp-2xl (5 section-cqi) and --sp-xl (3.75) over a
  // list 90 section-cqi wide.
  assert.match(base, /--logo-gap:\s*var\(--sp-2xl\)/);
  assert.match(dense, /--logo-gap:\s*var\(--sp-xl\)/);
  assert.equal(SP_2XL, 5 / 90);
  assert.equal(SP_XL, 3.75 / 90);
  // The tall and strip reflow: --sp-xl between columns, --sp-2xl between rows.
  const reflow = CSS.slice(CSS.indexOf('column-gap: var(--sp-xl)') - 400, CSS.indexOf('column-gap: var(--sp-xl)') + 40);
  assert.match(reflow, /row-gap:\s*var\(--sp-2xl\)/);

});

test('a 4:1 wordmark and a square share one area; a 1:2 crest stops at the band with half', () => {
  for (const dense of [false, true]) {
    const band = dense ? LOGO_BAND.dense : LOGO_BAND.default;
    const plan = planWall([4, 1, 0.5], { dense });
    assert.equal(plan.mode, 'packed');
    const [wide, square, crest] = areas(plan);
    assert.ok(Math.abs(wide - square) < 1e-12 && Math.abs(square - band * band) < 1e-12, `dense=${dense}: ${areas(plan)}`);
    assert.ok(Math.abs(crest - (band * band) / 2) < 1e-12, `dense=${dense}: crest ${crest}`);
  }
});

// The old wall's gaps on a canvas: the spacing tokens times --canvas-scale, or 0.75 of the 16:9
// tokens in compact.
const oldGaps = (slideAspect, { dense, compact } = {}) => {
  const reflow = ['tall', 'strip'].includes(familyFor(slideAspect));
  const s = compact ? COMPACT_SPACING : canvasScaleFor(slideAspect);
  return { reflow, gap: s * (reflow || dense ? SP_XL : SP_2XL), rowGap: s * (!reflow && dense ? SP_XL : SP_2XL) };
};
const CANVASES = [16 / 9, 4 / 3, 1, 0.8, 0.5625, 1080 / 2340];

test('a wall of one shape keeps its old size on every canvas, in every variant', () => {
  // The old wall drew each mark `contain` in a column-wide cell under the band. A wall of one row
  // fits every canvas, so nothing may shrink it.
  for (const slideAspect of CANVASES) {
    for (const dense of [false, true]) {
      for (const compact of [false, true]) {
        for (const captions of [false, true]) {
          const { reflow, gap } = oldGaps(slideAspect, { dense, compact });
          const cols = reflow ? (dense ? LOGO_COLS.reflowDense : LOGO_COLS.reflowDefault) : dense ? LOGO_COLS.dense : LOGO_COLS.default;
          const band = dense ? LOGO_BAND.dense : LOGO_BAND.default;
          const cell = (1 - (cols - 1) * gap) / cols;
          for (const a of [5, 3, 1.5, 1, 0.5, 0.25]) {
            const plan = planWall(new Array(cols).fill(a), { slideAspect, dense, compact, captions, family: familyFor(slideAspect) });
            const w = Math.min(cell, a * band);
            const tag = `aspect ${slideAspect.toFixed(2)} dense=${dense} compact=${compact} captions=${captions} mark ${a}`;
            // A mark too small to read keeps the old grid, which is its old size by definition.
            if (w * (w / a) < MIN_AREA_SHARE * band * band) {
              assert.equal(plan.mode, 'fallback', tag);
              continue;
            }
            assert.equal(plan.mode, 'packed', tag);
            for (const r of plan.result.rects) assert.ok(Math.abs(r.w - w) < 1e-9 && Math.abs(r.h - w / a) < 1e-9, `${tag}: ${r.w} vs ${w}`);
          }
        }
      }
    }
  }
});

test('the planned gaps are the old wall\'s on every canvas', () => {
  for (const slideAspect of CANVASES) {
    for (const dense of [false, true]) {
      for (const compact of [false, true]) {
        const { gap, rowGap } = oldGaps(slideAspect, { dense, compact });
        const plan = planWall([3, 1, 0.5], { slideAspect, dense, compact, family: familyFor(slideAspect) });
        assert.equal(plan.listStyle, `--logo-gx:${Math.floor(gap * 1e5) / 1e5};--logo-gy:${Math.floor(rowGap * 1e5) / 1e5}`);
      }
    }
  }
  // Measured on the base renders: square 0.0917, portrait 0.0812 / 0.1083, mobile 0.0954 / 0.1272.
  assert.match(planWall([1], { slideAspect: 1 }).listStyle, /--logo-gx:0\.0916/);
  assert.match(planWall([1], { slideAspect: 0.8, family: 'tall' }).listStyle, /--logo-gx:0\.0812.*--logo-gy:0\.1083/);
});

test('beside 3:1 wordmarks a square keeps its old size and the wordmarks keep theirs', () => {
  const band = LOGO_BAND.default;
  const cell = (1 - 3 * SP_2XL) / 4;
  const [word, square] = areas(planWall([3, 1, 3, 1], {}));
  assert.ok(Math.abs(word - (cell * cell) / 3) < 1e-12, `wordmark ${word}`);
  assert.ok(Math.abs(square - band * band) < 1e-12, `square ${square}`);
});

test('a wall that fits stands its rows band-tall, so they sit where the old rows did', () => {
  const band = LOGO_BAND.default;
  const plan = planWall([3, 3, 3, 3, 3, 3, 3, 3], {});
  for (const [i, r] of plan.result.rects.entries()) {
    const cell = Number(/--logo-cell:([\d.]+)/.exec(plan.itemStyles[i])[1]);
    const mpad = Number(/--logo-mpad:([\d.]+)/.exec(plan.itemStyles[i])[1]);
    assert.ok(Math.abs(r.h + 2 * mpad * cell - band) < 1e-4, `item ${i}`);
  }
});

test('no mark stands taller than the band, so no row is taller than the old wall\'s', () => {
  // A wall that fit before must fit whatever its heading does: the stage estimate cannot see a
  // heading that wraps, so the plan never spends height the old wall did not.
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 400; k++) {
    const n = 1 + Math.floor(rnd() * 14);
    const aspects = Array.from({ length: n }, () => 0.3 + rnd() * 5);
    const slideAspect = CANVASES[k % CANVASES.length];
    const opts = { dense: k % 2 === 1, compact: k % 3 === 0, captions: k % 4 === 0, slideAspect, family: familyFor(slideAspect) };
    const plan = planWall(aspects, opts);
    if (plan.mode !== 'packed') continue;
    const band = opts.dense ? LOGO_BAND.dense : LOGO_BAND.default;
    assert.ok(plan.result.rects.every((r) => r.h <= band + 1e-12), `case ${k}`);
  }
});

test('never more rows or more per row than the old wall, and never taller than the stage', () => {
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 300; k++) {
    const n = 1 + Math.floor(rnd() * 18);
    const aspects = Array.from({ length: n }, () => 0.25 + rnd() * 5.75);
    const dense = k % 2 === 1;
    const family = k % 5 === 0 ? 'tall' : undefined;
    const captions = k % 3 === 0;
    const plan = planWall(aspects, { dense, family, captions });
    const cols = family ? (dense ? 3 : 2) : dense ? 6 : 4;
    const band = dense ? LOGO_BAND.dense : LOGO_BAND.default;
    const { gap, rowGap } = family ? { gap: SP_XL, rowGap: SP_2XL } : oldGaps(16 / 9, { dense });
    const rows = Math.ceil(n / cols);
    const stage = (stageShare(16 / 9) - EYEBROW) / 0.9 / (16 / 9) - (captions ? rows * (captionShare(16 / 9) * (9 / 16)) / 0.9 : 0);
    // With no room left once the row gaps (and captions) are paid for, the wall keeps the old grid.
    if ((rows - 1) * rowGap >= stage) {
      assert.equal(plan.mode, 'fallback', `case ${k}`);
      continue;
    }
    // A wall that would pack below the legibility floor keeps the old grid too.
    if (plan.mode === 'fallback') continue;
    assert.ok(plan.result.area >= MIN_AREA_SHARE * band * band - 1e-12, `case ${k}: floor`);
    assert.ok(plan.result.rows.length <= rows, `case ${k}: rows`);
    assert.ok(plan.result.rows.every((r) => r.length <= cols), `case ${k}: per row`);
    assert.ok(1 / plan.result.aspect <= stage + 1e-9, `case ${k}: height`);
    // The DRAWN height: each item stands its mark plus the stamped padding (a fraction of its cell).
    const v = (i, name) => Number((new RegExp(`${name}:([\\d.]+)`).exec(plan.itemStyles[i]) || [0, 0])[1]);
    const drawn = plan.result.rows.reduce((t, row) => t + Math.max(...row.map((i) => plan.result.rects[i].h + 2 * v(i, '--logo-mpad') * v(i, '--logo-cell'))), 0) + (plan.result.rows.length - 1) * rowGap;
    assert.ok(drawn <= stage + 1e-4, `case ${k}: drawn height ${drawn} > ${stage}`);
    // A captioned wall never draws a mark taller than the band, as before.
    if (captions) assert.ok(plan.result.rects.every((r) => r.h <= band + 1e-9), `case ${k}: caption cap`);
    // Every row fills the line exactly, less the slack, so the browser breaks where the plan does.
    assert.equal(Number(/--logo-gx:([\d.]+)/.exec(plan.listStyle)[1]), Math.floor(gap * 1e5) / 1e5, `case ${k}: column gap`);
    // The STAMPED values of each row (cells, paddings, gaps) never sum past the width.
    for (const row of plan.result.rows) {
      const v = (i, name) => Number((new RegExp(`${name}:([\\d.]+)`).exec(plan.itemStyles[i]) || [0, 0])[1]);
      const used = row.reduce((s, i) => s + v(i, '--logo-cell') + v(i, '--logo-ps') + v(i, '--logo-pe'), 0) + (row.length - 1) * Number(/--logo-gx:([\d.]+)/.exec(plan.listStyle)[1]);
      assert.ok(used <= 1, `case ${k}: stamped row ${used}`);
    }
  }
});

test('compact shrinks both gaps as the spacing scale does, so its cells widen as the old wall\'s did', () => {
  const shared = fs.readFileSync(path.join(__dirname, '../../../lib/shared/shared.styles.css'), 'utf8');
  const two = (sel) => Number(new RegExp(`${sel}:\\s*calc\\(([\\d.]+)`).exec(shared)[1]);
  assert.ok(Math.abs(two('--sp-2xl') / 5 - COMPACT_SPACING) < 1e-9, 'compact --sp-2xl is 0.75 of the 5 section-cqi default');
  const plan = planWall([3, 3, 3, 3], { compact: true });
  assert.match(plan.listStyle, /--logo-gx:0\.04166/);
  const cell = (1 - 3 * SP_2XL * COMPACT_SPACING) / 4;
  for (const r of plan.result.rects) assert.ok(Math.abs(r.w - cell) < 1e-6, `${r.w} vs ${cell}`);
});

test('rows are balanced: ten marks at four a row break 4/3/3, nine break 3/3/3', () => {
  assert.deepEqual(planWall(new Array(10).fill(3), {}).result.rows.map((r) => r.length), [4, 3, 3]);
  assert.deepEqual(planWall(new Array(9).fill(3), {}).result.rows.map((r) => r.length), [3, 3, 3]);
});

test('a wall that would pack its marks too small to read keeps the old grid, so the overflow still shows', () => {
  // 24 captioned marks in dense: the old wall overflowed; packing them fit only at about 5 px.
  const many = Array.from({ length: 24 }, (_, i) => [4, 1, 0.5, 3][i % 4]);
  assert.deepEqual(planWall(many, { dense: true, captions: true }), { mode: 'fallback' });
});

test('a shape mosaico would read as 1:1 leaves the wall on the old grid', () => {
  // A 1:20 rule planned as a square drew twenty times too tall.
  for (const a of [0.05, 0.01, 20, 100]) assert.deepEqual(planWall([a, 1, 3], {}), { mode: 'fallback' }, String(a));
  assert.equal(planWall([0.06, 1, 3, 4], {}).mode, 'packed');
});

test('wider than 16:9 the stage is the 16:9 content box, so a wall that fits keeps its size', () => {
  // mobile-landscape (1560x720): the list stays 0.9 of a 16:9 width at this height.
  for (const captions of [false, true]) {
    const wide = planWall(new Array(8).fill(1), { captions, slideAspect: 1560 / 720 });
    const hd = planWall(new Array(8).fill(1), { captions });
    assert.equal(JSON.stringify(wide.itemStyles), JSON.stringify(hd.itemStyles), `captions=${captions}`);
  }
});

test('an unknown mark leaves the whole wall on the old grid', () => {
  assert.deepEqual(planWall([3, null, 1], {}), { mode: 'fallback' });
  assert.deepEqual(planWall([], {}), { mode: 'fallback' });
});

test('the stage estimate follows the measured canvases and stays below them', () => {
  // Measured stage share of the slide height, no eyebrow (see STAGE_SHARE).
  for (const [aspect, measured] of [[16 / 9, 0.608], [4 / 3, 0.706], [1, 0.733], [0.8, 0.751], [0.5625, 0.819], [0.4615, 0.85]]) {
    assert.ok(Math.abs(stageShare(aspect) - measured) < 1e-9, String(aspect));
    assert.ok(stageShare(aspect) - EYEBROW < measured);
  }
  assert.ok(stageShare(1.5) < 0.706 && stageShare(1.5) > 0.608);
});

test('the caption allowance is the measured one per canvas, with no margin', () => {
  // Measured on the base renders, mark foot to item foot, as a share of the slide's short side.
  for (const [aspect, measured] of [[16 / 9, 0.078], [4 / 3, 0.059], [1, 0.075], [0.8, 0.098], [0.5625, 0.1], [0.4615, 0.101]]) {
    assert.ok(Math.abs(captionShare(aspect) - measured) < 1e-9, String(aspect));
  }
});

test('a nonsense slide aspect is ignored, not planned for', () => {
  const plain = JSON.stringify(planWall([4, 1, 0.5], {}).itemStyles);
  for (const slideAspect of [784 / 120, 0, -1, NaN]) assert.equal(JSON.stringify(planWall([4, 1, 0.5], { slideAspect }).itemStyles), plain, String(slideAspect));
});

test('a mark\'s aspect comes from its inline svg or a data: SVG mask', () => {
  assert.equal(aspectOfMarkHtml('<span class="logo-mark logo-mark-svg"><svg viewBox="0 0 320 80"></svg></span>'), 4);
  const b64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="80"/>').toString('base64');
  assert.equal(aspectOfMarkHtml(`<span class="logo-mark" style="--logo-mask:url('data:image/svg+xml;base64,${b64}')"></span>`), 0.5);
  assert.equal(aspectOfMarkHtml(`<span class="logo-mark" style="--logo-mask:url('data:image/svg+xml,${encodeURIComponent('<svg viewBox="0 0 10 10">')}')"></span>`), 1);
  // The Studio's asset inliner writes `;charset=utf-8`; a media-type parameter must not hide the mark.
  assert.equal(aspectOfMarkHtml(`<span class="logo-mark" style="--logo-mask:url('data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg viewBox="0 0 320 80">')}')"></span>`), 4);
  assert.equal(aspectOfMarkHtml(`<span class="logo-mark" style="--logo-mask:url('data:image/svg+xml;charset=utf-8;base64,${b64}')"></span>`), 0.5);
  // The real producer (the Studio's inliner), with a BOM and single-quoted attributes it must escape.
  const { bytesToDataUri } = require('../../../lib/core/data-uri');
  const produced = bytesToDataUri(Buffer.from("\uFEFF<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 80'></svg>"), 'image/svg+xml');
  assert.equal(aspectOfMarkHtml(`<span class="logo-mark" style="--logo-mask:url('${produced}')"></span>`), 4);
  assert.equal(aspectOfMarkHtml(`<span class="logo-mark" style="--logo-mask:url('https://x.test/a.svg')"></span>`), null);
});

const mark = (w, h, label) => `<span class="logo-mark logo-mark-svg" role="img" aria-label="${label}"><svg viewBox="0 0 ${w} ${h}"><path d="M0 0"/></svg></span>`;
const section = (cls, items) => `<section class="${cls}" data-family="wide"><div class="cell-stage">\n\n<ul>\n${items.join('\n')}\n</ul>\n</div></section>`;

test('stampWall stamps the list and each top-level item, and is idempotent', () => {
  const html = section('logo-wall', [`<li>${mark(320, 80, 'A')}</li>`, `<li>${mark(120, 120, 'B')}\n<ul>\n<li>B</li>\n<li><code>Seed</code></li>\n</ul>\n</li>`, `<li>${mark(80, 160, 'C')}</li>`]);
  const out = stampWall(html, 16 / 9);
  assert.match(out, /<ul data-logo-wall="packed" style="--logo-gx:0\.05555;--logo-gy:0\.05555">/);
  const styled = [...out.matchAll(/<li style="(--logo-cell[^"]*)"/g)].map((m) => m[1]);
  assert.equal(styled.length, 3, 'the caption list items are not marks');
  assert.deepEqual(styled, planWall([4, 1, 0.5], { captions: true, family: 'wide', slideAspect: 16 / 9 }).itemStyles);
  assert.equal(stampWall(out, 16 / 9), out);
  // A list that carries its own attributes keeps them, style merged after the plan's.
  const own = stampWall(html.replace('<ul>', '<ul class="x" style="color:red">'), 16 / 9);
  assert.match(own, /<ul data-logo-wall="packed" class="x" style="--logo-gx:[\d.]+;--logo-gy:[\d.]+;color:red">/);
  assert.equal(stampWall(own, 16 / 9), own);
});

test('stampWall leaves other sections alone and marks an unreadable wall as fallback', () => {
  const other = section('cards-grid', [`<li>${mark(1, 1, 'A')}</li>`]);
  assert.equal(stampWall(other, 16 / 9), other);
  const remote = section('logo-wall dense', [`<li><span class="logo-mark" role="img" style="--logo-mask:url('https://x.test/a.svg')"></span></li>`]);
  const out = stampWall(remote, 16 / 9);
  assert.match(out, /<ul data-logo-wall="fallback">/);
  assert.doesNotMatch(out, /--logo-cell/);
});

test('the packed CSS reads every stamped property', () => {
  for (const v of ['--logo-gx', '--logo-gy', '--logo-cell', '--logo-ps', '--logo-pe', '--logo-mw', '--logo-ar', '--logo-mpad']) assert.match(CSS, new RegExp(`var\\(${v}`), v);
  // After the family reflow, so a packed wall's columns come from the packer.
  assert.ok(CSS.indexOf('ul[data-logo-wall="packed"]') > CSS.indexOf('[data-family="tall"]'));
});

// MEASURED COLUMNS (owner, 2026-11-15; fit-everywhere-model.md §25). The page measures a captioned wall it
// drew (`measureWall`); only a wall that overflowed is re-planned from the measurement.
const { restampWall } = require('../../../lib/core/logo-wall-pack');

test('a measured plan drops columns only while the measured caption is wider than the cell', () => {
  const eight = Array(8).fill(3);
  const base = { family: 'square', slideAspect: 1, captions: true };
  const perRow = (p) => Math.max(...p.result.rows.map((r) => r.length));
  // At the measured spacing (--sp-xl, 0.06875 of the list at square) a four-column cell is
  // (1 - 3 x 0.06875) / 4 = 0.198 of the list. A caption just under it keeps four; just over it, three.
  assert.equal(perRow(planWall(eight, { ...base, measured: { captionW: 0.19, captionH: 0.1, stage: 0.9 } })), 4);
  assert.equal(perRow(planWall(eight, { ...base, measured: { captionW: 0.2, captionH: 0.1, stage: 0.9 } })), 3);
});

test('a measured plan packs against the measured room, so its rows and captions fit it', () => {
  const m = { captionW: 0.25, captionH: 0.123, stage: 0.642 };
  const plan = planWall(Array(8).fill(3), { family: 'square', slideAspect: 1, captions: true, measured: m });
  assert.equal(plan.mode, 'packed');
  const gy = Number(/--logo-gy:([\d.]+)/.exec(plan.listStyle)[1]);
  const rows = plan.result.rows;
  const drawn = rows.reduce((t, row) => t + Math.max(...row.map((i) => plan.result.rects[i].h)), 0) + (rows.length - 1) * gy + rows.length * m.captionH;
  // Planned against the estimates instead (a taller stage, a shorter caption), the marks come out taller
  // and these rows run past the room the page measured.
  assert.ok(drawn <= m.stage + 1e-3, `drawn ${drawn} past the measured room ${m.stage}`);
});

test('a measured plan that cannot pack changes nothing: restampWall keeps the stamp the wall has', () => {
  const svg = '<svg viewBox="0 0 30 10"></svg>';
  const li = (name) => `<li><span class="logo-mark" role="img">${svg}</span><ul><li>${name}</li></ul></li>`;
  const section = `<section class="logo-wall" data-family="square"><div class="cell-stage"><ul>${['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(li).join('')}</ul></div></section>`;
  const once = stampWall(section, 1);
  // Captions that take nearly all the room leave the marks under the legibility floor: the plan falls back.
  const m = { captionW: 0.25, captionH: 0.3, stage: 0.5 };
  assert.equal(planWall(Array(8).fill(3), { family: 'square', slideAspect: 1, captions: true, measured: m }).mode, 'fallback');
  assert.equal(restampWall(once, 1, m), once);
});

test('restampWall takes the whole old stamp off, captions included, and keeps the author\'s styles', () => {
  const svg = '<svg viewBox="0 0 30 10"></svg>';
  const li = (name) => `<li><span class="logo-mark" role="img">${svg}</span><ul><li>${name}</li><li><code>{Seed}</code></li></ul></li>`;
  const section = `<section class="logo-wall" data-family="square"><div class="cell-stage"><ul style="color:red">${['A', 'B', 'C', 'D', 'E'].map(li).join('')}</ul></div></section>`;
  const once = stampWall(section, 1);
  assert.match(once, /data-logo-wall="packed"/);
  const again = restampWall(once, 1, { captionW: 0.25, captionH: 0.1, stage: 0.8 });
  // One stamp per tag: no item carries two sets of `--logo-cell`, however deep its caption list sits.
  for (const tag of again.match(/<li[^>]*>/g)) assert.ok((tag.match(/--logo-cell:/g) || []).length <= 1, tag);
  assert.equal((again.match(/data-logo-wall=/g) || []).length, 1);
  assert.match(again, /style="[^"]*color:red/);
  // Only the stamp's own properties come off: an author's `--logo-ink` stays.
  const inked = stampWall(section.replace('<li><span', '<li style="--logo-ink:red"><span'), 1);
  assert.match(inked, /--logo-ink:red/);
  assert.match(restampWall(inked, 1, { captionW: 0.25, captionH: 0.1, stage: 0.8 }), /--logo-ink:red/);
  assert.notEqual(again, once, 'the measured plan differs from the estimated one');
});

describe('logo wall — equal tiles', () => {
  const { planTiles, stampWall: stamp } = require('../../../lib/core/logo-wall-pack.js');
  const widthOf = (p) => Number(/--logo-col:([\d.]+)/.exec(p.listStyle)[1]);
  const gapOf = (p) => Number(/--logo-gx:([\d.]+)/.exec(p.listStyle)[1]);
  const sideOf = (p) => Number(/--logo-side:([\d.]+)/.exec(p.listStyle)[1]);

  test('the rows: four across, five and six by three, more by four; dense by six', () => {
    const rows = (n, o) => { const p = planTiles(n, o); return `${p.cols}x${p.rows}`; };
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12].map((n) => rows(n)), ['1x1', '2x1', '3x1', '4x1', '3x2', '3x2', '4x2', '4x2', '3x3', '4x3']);
    assert.deepEqual([12, 18].map((n) => rows(n, { dense: true })), ['6x2', '6x3']);
  });
  test('one or two logos get the tile of three', () => {
    assert.equal(planTiles(1).tile, planTiles(3).tile);
    assert.equal(planTiles(2).tile, planTiles(3).tile);
  });
  test('the browser breaks the rows where the plan does: a planned row fits, one tile more does not', () => {
    for (const slideAspect of [16 / 9, 4 / 3, 1, 9 / 16, 21 / 9]) for (let n = 1; n <= 24; n++) for (const captions of [false, true]) {
      const p = planTiles(n, { slideAspect, captions });
      const room = 1 - 2 * sideOf(p);
      const row = (k) => k * widthOf(p) + (k - 1) * gapOf(p);
      assert.ok(row(p.cols) <= room, `${n} at ${slideAspect}: the row fits`);
      if (n > p.cols) assert.ok(row(p.cols + 1) > room, `${n} at ${slideAspect}: no further tile fits`);
    }
  });
  test('the stamp: one size on the list, nothing on the items, and a second pass changes nothing', () => {
    const li = '<li><span class="logo-tile"><img src="a.svg" alt="A"></span></li>';
    const html = `<section class="logo-wall"><div class="cell-stage"><ul>${li.repeat(5)}</ul></div></section>`;
    const out = stamp(html, 16 / 9);
    assert.match(out, /<ul data-logo-wall="tiles" style="--logo-gx:[^"]+--logo-side:[^"]+">/);
    assert.equal(out.split(li).length - 1, 5);
    assert.equal(stamp(out, 16 / 9), out);
  });
});
