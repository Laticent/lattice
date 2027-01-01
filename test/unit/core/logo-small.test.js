/** Logos too small to read (lib/core/logo-small.js), and the finding the Studio shows for one (lint-core `smallLogoFindings`). */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SMALL_LOGO_PT, smallLogosIn } = require('../../../lib/core/logo-small.js');
const { smallLogoFindings } = require('../../../lib/authoring/lint-core.js');

/** One 960 × 540 slide whose tiles are `high` pixels high, so a pixel is a point. */
function slides(html, high = 48) {
  const { document } = new JSDOM(html).window;
  for (const el of document.querySelectorAll('*')) el.getBoundingClientRect = () => (el.tagName === 'SECTION' ? { width: 960, height: 540 } : { width: high * 2.5, height: high });
  return [...document.querySelectorAll('section')];
}
const tile = (ink, alt) => `<li><span class="logo-tile" style="--logo-ink:${ink}"><img alt="${alt}"></span></li>`;

describe('logos too small to read', () => {
  test('a long name is named with its place on the wall and its height; one that is big enough is not', () => {
    const found = smallLogosIn(slides(`<section></section><section><ul>${tile(0.5, 'Acme')}${tile(0.2, 'Long Name')}</ul></section>`), SMALL_LOGO_PT);
    assert.deepEqual(found, [{ slide: 2, alt: 'Long Name', pt: 9.6, item: 2 }]);
  });
  test('the deck logo counts too, and a logo with no tile is never measured', () => {
    const found = smallLogosIn(slides('<section><img class="deck-logo" style="--logo-ink:0.2"></section><section><img class="deck-logo"><ul><li><span class="logo-tile"><span class="logo-mark"></span></span></li></ul></section>'), SMALL_LOGO_PT);
    assert.deepEqual(found, [{ slide: 1, alt: '', pt: 9.6, item: 0 }]);
  });
  test('the Studio’s finding lands on that logo’s line, and the deck logo’s on `logo:`', () => {
    const src = '---\nlogo: wide.svg\n---\n\n## A\n\n---\n\n<!-- @meta{class=logo-wall} -->\n\n## B\n\n- ![Acme](a.svg)\n- ![Long Name](b.svg)\n  - Since 2020\n';
    const found = smallLogoFindings(src, [{ slide: 1, alt: 'Long Name', pt: 9.6, item: 2 }, { slide: 1, alt: '', pt: 8, item: 0 }]);
    assert.deepEqual(found.map((f) => [f.slide, f.line, f.rule]), [[2, '- ![Long Name](b.svg)', 'logo-too-small'], [0, 'logo: wide.svg', 'logo-too-small']]);
    assert.match(found[0].message, /only 9\.6 points high/);
  });
  test('a report that no longer matches the text says nothing', () => {
    assert.deepEqual(smallLogoFindings('<!-- @meta{class=logo-wall} -->\n\n- ![New](a.svg)\n', [{ slide: 1, alt: 'Old', pt: 9, item: 1 }]), []);
  });
});
