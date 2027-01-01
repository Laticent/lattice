/**
 * Logos too small to read, measured on the drawn slide (engineering/decisions/2027-01-01-logo-tiles.md §5). Every tile on a
 * wall has one size, so a long company name can end up tiny; most companies have a stacked logo for exactly that case.
 *
 * `smallLogosIn` uses nothing outside itself, so the command line can run its source in the export page. A tile carries the
 * logo's own height as a share of the tile (`--logo-ink`, lib/core/logo-tile.js).
 */

/** Points, on a slide 540 points high: a printed 16:9 slide, or its short side for the other shapes. */
const SMALL_LOGO_PT = 11;

/**
 * @param {Element[]} slides  the deck's slide sections
 * @param {number} least      points
 * @returns {{ slide: number, alt: string, pt: number, item: number }[]}  `item` is the logo's place on its wall from 1, or 0 for the deck logo
 */
function smallLogosIn(slides, least) {
  const out = [];
  slides.forEach((section, i) => {
    const box = section.getBoundingClientRect();
    const points = 540 / Math.min(box.width, box.height);
    for (const el of section.querySelectorAll('.logo-tile, :scope > img.deck-logo')) {
      const ink = Number.parseFloat(el.style.getPropertyValue('--logo-ink'));
      const pt = ink * el.getBoundingClientRect().height * points;
      if (!(pt > 0 && pt < least)) continue;
      const li = el.closest('li');
      const img = el.querySelector('img');
      out.push({ slide: i + 1, alt: img ? img.getAttribute('alt') || '' : '', pt: Math.round(pt * 10) / 10, item: li ? [...li.parentElement.children].indexOf(li) + 1 : 0 });
    }
  });
  return out;
}

module.exports = { SMALL_LOGO_PT, smallLogosIn };
