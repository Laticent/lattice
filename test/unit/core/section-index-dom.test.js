/**
 * Unit: `applyToDom` in lib/core/section-index.js.
 *
 * In a VIRTUAL document (the Playground's filmstrip, `.lattice[data-lv]`, which holds only the
 * slides in view) it keeps a number the engine already stamped: a recount would renumber divider 5
 * as 01. Everywhere else — an export among them, which splits pages after the engine stamped — it
 * recounts, exactly as before.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SECTION_INDEX_ATTR, applyToDom, stampValue } = require('../../../lib/core/section-index');

const wrap = (inner, virtual) => `<body><article class="lattice"${virtual ? ' data-lv=""' : ''}>${inner}</article></body>`;
const divider = (stamp) => `<section class="divider numbered"><h2${stamp == null ? '' : ` ${SECTION_INDEX_ATTR}="${stamp}"`}>Part</h2></section>`;

describe('section-index applyToDom', () => {
  test('in a virtual document, a heading the engine stamped keeps its number', () => {
    const doc = new JSDOM(wrap(divider(stampValue(5)), true)).window.document;
    applyToDom(doc);
    assert.equal(doc.querySelector('h2').getAttribute(SECTION_INDEX_ATTR), stampValue(5));
  });

  test('anywhere else (an export) the pass recounts, as it always has', () => {
    const doc = new JSDOM(wrap(`${divider(stampValue(1))}${divider(stampValue(3))}`, false)).window.document;
    applyToDom(doc);
    assert.deepEqual([...doc.querySelectorAll('h2')].map((h) => h.getAttribute(SECTION_INDEX_ATTR)), [stampValue(1), stampValue(2)]);
  });

  test('in a virtual document, an unstamped heading is numbered by position, counting the stamped ones', () => {
    const doc = new JSDOM(wrap(`${divider(stampValue(1))}${divider(null)}${divider(null)}`, true)).window.document;
    applyToDom(doc);
    assert.deepEqual(
      [...doc.querySelectorAll('h2')].map((h) => h.getAttribute(SECTION_INDEX_ATTR)),
      [stampValue(1), stampValue(2), stampValue(3)],
    );
  });

  test('a document the engine never ran over is numbered from 1', () => {
    const doc = new JSDOM(wrap(`${divider(null)}${divider(null)}`, false)).window.document;
    applyToDom(doc);
    assert.deepEqual([...doc.querySelectorAll('h2')].map((h) => h.getAttribute(SECTION_INDEX_ATTR)), [stampValue(1), stampValue(2)]);
  });
});

// A deck that mixes plain and numbered dividers: the numeral is the section's place in the deck,
// the same number the section rail lights and the divider's marker prints, so EVERY divider that
// opens a section advances it. Counting only numbered ones printed `01` on the third section.
// A `divider light` opens none (deck facts §8 q2), so it neither advances the series nor takes a number.
describe('section-index — every divider that opens a section advances the series', () => {
  const { applyToHtml } = require('../../../lib/core/section-index');
  const sec = (c, i) => `<section class="${c}" data-lattice-slide="x">${i}</section>`;
  const html = sec('divider', '<h2>A</h2>') + sec('content', '<h2>x</h2>') + sec('divider', '<h2>B</h2>')
    + sec('divider light numbered', '<h2>Zoom</h2>') + sec('divider numbered', '<h2>C</h2>');
  test('both arms number the third section 03, skip the light one, and stamp only the numbered section', () => {
    const out = applyToHtml(html);
    assert.equal((out.match(new RegExp(SECTION_INDEX_ATTR, 'g')) || []).length, 1);
    assert.match(out, new RegExp(`<h2 ${SECTION_INDEX_ATTR}="03">C`));
    const d = new JSDOM(`<body>${html}</body>`).window.document;
    applyToDom(d);
    assert.deepEqual([...d.querySelectorAll(`[${SECTION_INDEX_ATTR}]`)].map((h) => h.getAttribute(SECTION_INDEX_ATTR)), ['03']);
  });
  test('a stale stamp on a light numbered divider comes off in both arms', () => {
    const stale = html.replace('<h2>Zoom</h2>', `<h2 ${SECTION_INDEX_ATTR}="03">Zoom</h2>`);
    assert.doesNotMatch(applyToHtml(stale), new RegExp(`${SECTION_INDEX_ATTR}="03">Zoom`));
    const d = new JSDOM(`<body>${stale}</body>`).window.document;
    applyToDom(d);
    assert.deepEqual([...d.querySelectorAll(`[${SECTION_INDEX_ATTR}]`)].map((h) => h.textContent), ['C']);
  });
});
