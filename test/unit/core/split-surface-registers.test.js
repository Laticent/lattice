/**
 * A split run keeps the deck's SURFACE registers on every page it emits (#2305).
 *
 * `roleOpenTag` replaces a re-authored page's class list, and it used to carry only the canvas
 * axis across that swap. A `finish: atrium` deck therefore rendered its split covers and every
 * carousel page with no finish at all, while the same run's auto-split body pages — built with
 * the additive `addClass` — kept it. Measured on examples/finish-canvas-light-half.md: 8 of 13
 * rendered pages carried the finish, and none of the 6 accent covers or carousel pages did.
 *
 * Three things have to hold for a finish to survive a split, and each is pinned here:
 *   1. the register TOKENS ride across the class swap (lib/core/surface-registers.js);
 *   2. the page gets a `.finish-layer` wrapper, which the compositor draws on — a re-authored page
 *      is built from the masthead, not the source's children, so it arrives without one;
 *   3. the wrapper lands AFTER a deck logo, which is every render path's first child.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');

const { isSurfaceRegisterToken } = require('../../../lib/core/surface-registers');
const { roleOpenTag } = require('../../../lib/core/split-envelope');
const { splitDoc } = require('../../../lib/core/auto-split');
const { applyFinishLayerToHtml } = require('../../../lib/core/finish-layer');
const { DRAWING_TOKENS } = require('../../../lib/core/resolve-drawing');
const { STAMP_SHAPE_TOKENS } = require('../../../lib/core/resolve-stamp-shape');
const { STATUS_SHAPE_TOKENS } = require('../../../lib/core/resolve-status-shape');
const spectrum = require('../../../lib/core/resolve-spectrum');
const { SLIDE_CORNERS_TOKENS } = require('../../../lib/core/resolve-slide-corners');
const { FIT_TOKENS } = require('../../../lib/core/resolve-fit');
const { HEADING_RULE_TOKENS } = require('../../../lib/core/resolve-heading-rule');
const { EYEBROW_TOKENS } = require('../../../lib/core/resolve-eyebrow');
const { INLINE_CODE_TOKENS } = require('../../../lib/core/resolve-inline-code');
const { HEADLINE_ALIGN_TOKENS } = require('../../../lib/core/resolve-headline-align');
const { CARD_LIFT_TOKENS } = require('../../../lib/core/resolve-card-lift');
const { CLAIM_TOKENS } = require('../../../lib/core/resolve-claim');
const { ALIGN_TOKENS } = require('../../../lib/core/resolve-align');
const { COLOR_MODE_TOKENS } = require('../../../lib/core/color-mode');

const classOf = (tag) => (tag.match(/\sclass="([^"]*)"/) || ['', ''])[1].split(/\s+/);
const modsOf = (tag) => ((tag.match(/\sdata-split-mods="([^"]*)"/) || ['', ''])[1] || '').split(/\s+/).filter(Boolean);
const FINISH_LAYER = '<div class="finish-layer" aria-hidden="true"><i class="finish-layer-mask"></i></div>';

describe('core: which registers ride a split page', () => {
  // Read off each register's OWN list, so a value added to a register is covered without an
  // edit here — and a register that should ride but is missing from the kernel fails by name.
  const riding = {
    mode: DRAWING_TOKENS, 'stamp-shape': STAMP_SHAPE_TOKENS, 'status-shape': STATUS_SHAPE_TOKENS,
    spectrum: spectrum.SPECTRUM_REGISTER.TOKENS, 'card-spectrum': spectrum.CARD_SPECTRUM_REGISTER.TOKENS,
    'trim-spectrum': spectrum.TRIM_SPECTRUM_REGISTER.TOKENS, 'slide-corners': SLIDE_CORNERS_TOKENS, fit: FIT_TOKENS,
    'heading-rule': HEADING_RULE_TOKENS, eyebrow: EYEBROW_TOKENS, 'inline-code': INLINE_CODE_TOKENS,
    'headline-align': HEADLINE_ALIGN_TOKENS, 'card-lift': CARD_LIFT_TOKENS,
    'card-tag': require('../../../lib/core/resolve-card-tag').CARD_TAG_TOKENS,
  };

  test('every token of every surface register rides', () => {
    const missing = Object.entries(riding).flatMap(([reg, list]) =>
      list.filter((t) => !isSurfaceRegisterToken(t)).map((t) => `${reg}:${t}`));
    assert.deepEqual(missing, []);
  });

  test('the finish axis rides whole — compositor, preset and opt-out', () => {
    for (const t of ['finish', 'finish-atrium', 'finish-my-saved-one', 'no-finish']) {
      assert.ok(isSurfaceRegisterToken(t), t);
    }
    // The Studio specimen is not a finish (resolve-finish.js), and must not activate one.
    assert.equal(isSurfaceRegisterToken('finish-preview'), false);
  });

  test('the two LAYOUT registers stay behind, and so does everything that is not a register', () => {
    for (const t of [...CLAIM_TOKENS, ...ALIGN_TOKENS, 'checklist', 'content', 'cat-3', 'compact', 'form']) {
      assert.equal(isSurfaceRegisterToken(t), false, t);
    }
    // The canvas axis rides too, but through its own list — the two sets must stay disjoint so
    // neither can be edited to shadow the other.
    for (const t of COLOR_MODE_TOKENS) assert.equal(isSurfaceRegisterToken(t), false, t);
  });
});

describe('core: roleOpenTag keeps the surface registers across the class swap', () => {
  const tag = '<section id="s1" class="split-panel cat-3 finish finish-atrium stamp-shape-seal slide-corners-rounded claim-hero align-top dark form" data-lattice-slide="4">';
  const out = roleOpenTag(tag, 'content split-panel-split split-panel-cover form', true, 'cover', 'split-panel');

  test('the finish and the other surface registers ride as CLASSES', () => {
    const cls = classOf(out);
    for (const t of ['finish', 'finish-atrium', 'stamp-shape-seal', 'slide-corners-rounded', 'dark']) assert.ok(cls.includes(t), `${t} missing: ${cls.join(' ')}`);
    assert.ok(cls.includes('split-panel-cover'), 'the role class still replaces the layout');
    assert.ok(!cls.includes('split-panel'), 'the layout token is still the class being replaced');
  });

  test('they are NOT also stamped as data — one channel per token', () => {
    const mods = modsOf(out);
    for (const t of ['finish', 'finish-atrium', 'stamp-shape-seal', 'slide-corners-rounded']) assert.ok(!mods.includes(t), `${t} in data: ${mods}`);
  });

  test('the layout registers stay behind as data, like any other authored modifier', () => {
    const cls = classOf(out);
    assert.ok(!cls.includes('claim-hero') && !cls.includes('align-top'), cls.join(' '));
    assert.deepEqual(modsOf(out).sort(), ['align-top', 'cat-3', 'claim-hero']);
  });
});

describe('core: the finish layer wrapper', () => {
  const LOGO = '<img class="deck-logo" src="l.svg" alt="" aria-hidden="true">';

  test('lands first on a finish section, and not at all on a plain one', () => {
    assert.equal(applyFinishLayerToHtml('<section class="a finish"><p>x</p></section>'), `<section class="a finish">${FINISH_LAYER}<p>x</p></section>`);
    assert.equal(applyFinishLayerToHtml('<section class="a"><p>x</p></section>'), '<section class="a"><p>x</p></section>');
  });

  test('lands AFTER a leading deck logo, so the logo stays the first child', () => {
    const out = applyFinishLayerToHtml(`<section class="a finish">${LOGO}<p>x</p></section>`);
    assert.equal(out, `<section class="a finish">${LOGO}${FINISH_LAYER}<p>x</p></section>`);
  });

  test('is idempotent with and without a logo — no second wrapper', () => {
    for (const s of [`<section class="a finish">${FINISH_LAYER}<p>x</p></section>`, `<section class="a finish">${LOGO}${FINISH_LAYER}<p>x</p></section>`]) {
      assert.equal(applyFinishLayerToHtml(s), s);
    }
  });

  test('whitespace between the tag, the logo and the wrapper does not read as unwrapped', () => {
    for (const s of [`<section class="a finish">\n${FINISH_LAYER}<p>x</p></section>`, `<section class="a finish">\n${LOGO}\n${FINISH_LAYER}<p>x</p></section>`]) {
      assert.equal(applyFinishLayerToHtml(s), s);
    }
  });

  test('a preset alone implies the compositor class', () => {
    assert.match(applyFinishLayerToHtml('<section class="a finish-atrium"><p></p></section>'), /class="a finish-atrium finish"><div class="finish-layer"/);
  });
});

describe('core: a split run of a finish deck is finished on EVERY page', () => {
  const cap = { cards: { axis: 'item', hard: 4 } };
  const list = (n) => `<ul>${Array.from({ length: n }, (_, i) => `<li>item ${i + 1}</li>`).join('')}</ul>`;
  const doc = `<section data-lattice-slide="1" class="cards finish finish-atrium form">${FINISH_LAYER}<h2>T</h2>${list(3)}</section>`;
  const { html, changed } = splitDoc(doc, cap);
  const pages = html.split(/(?=<section\b)/).filter((p) => p.startsWith('<section'));

  test('the cover and every body page carry the finish class and exactly one wrapper', () => {
    assert.equal(changed, 1);
    assert.equal(pages.length, 4, 'cover + three bodies');
    for (const p of pages) {
      const open = p.match(/^<section\b[^>]*>/)[0];
      assert.ok(classOf(open).includes('finish-atrium'), `no finish: ${open}`);
      assert.equal((p.match(/class="finish-layer"/g) || []).length, 1, `finish layer count on ${open}`);
      assert.ok(p.slice(open.length).startsWith(FINISH_LAYER), `the wrapper is not the first child: ${open}`);
    }
    assert.match(pages[0], /data-split-role="cover"/);
  });

  test('a deck with no finish gets no wrapper — the re-application is not a stamp', () => {
    const plain = splitDoc(`<section data-lattice-slide="1" class="cards form"><h2>T</h2>${list(3)}</section>`, cap).html;
    assert.ok(!/class="finish-layer"/.test(plain));
  });
});
