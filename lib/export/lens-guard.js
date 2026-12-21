/**
 * lib/export/lens-guard.js — THE #2053 CHECK for a lens export (engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §12; issue #2053).
 *
 * A lens export drops slides. Deck CSS that selects a slide by position (`section:nth-of-type(3)`, `section[id="3"]`,
 * `:is(section) + :is(section)`, an escape, a `--css` sheet) then lands on a different slide: a hidden sentence shows in
 * the sent file, a confidential mark disappears. No comparison of text or markup sees it, because the markup of every kept
 * slide is the same on both sides; only what a browser COMPUTES changes. So this renders both decks in a real browser and
 * compares, element by element, what a reader would see of each kept slide.
 *
 * WHAT IT COMPARES, per element of a kept slide: `display`, `visibility`, `opacity`, the box's size, and what `::before`
 * and `::after` draw, with every digit folded: the engine numbers pages with them, and a page number that changes from 7
 * to 3 is the export working, not a leak. Likewise the size of a box the engine sizes from the page's position (the page
 * number, the progress track) is not compared.
 *
 * THE COMPARISON ITSELF lives in lib/core/lens-drift.mjs, shared with the Studio's Lenses panel (HARD RULE #1); this file
 * is its Puppeteer host: the page, its stylesheet through the one style sanitizer, and the two reads.
 *
 * HOW SLIDES PAIR. A kept slide's markup is the same in both renders except what the engine numbers by position (the
 * section's `id`, its page stamps, its description's id); with those removed, each kept section matches its section in
 * the full render, in order. A section with no match (an agenda the engine fills from the slides that are there) is the
 * engine's own position effect and is reported as `unpaired`, not compared.
 *
 * Measured cost (2026-12-13, this container, PR #4137): about 0.6 s on a 38-slide deck and 1.6 s on a 232-slide deck,
 * against exports of 15 s and 65 s; the owner was asked whether to run it on every export (default: yes).
 */

const { sanitizeStyleText } = require('../core/sanitize-style-text.js');
const { CHROME_SELECTOR, compareReads, driftDigest, pairedIndices, pairSections, readSections, sectionKey } = require('../core/lens-drift.mjs');

/** The page a render is compared in: the export's own stylesheet (through the one style sanitizer, HARD RULE #22: a
 *  `</style>` in author CSS must not end the element), the slides, and no script. */
function pageHtml(css, slides) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${sanitizeStyleText(css)}</style></head><body><main id="deck">${slides.join('\n')}</main></body></html>`;
}

/**
 * Compare what a reader sees of each kept slide in the full deck and in the lens's deck.
 * @param {{ newPage(): Promise<any> }} browser a Puppeteer browser (the export's own)
 * @param {{ css: string, full: string[], cut: string[] }} decks the export's stylesheet, and each render's top-level
 *   section strings, in order
 * @returns {Promise<{ drift: Array<{ page: number, entries: Array<[number, string, string, string, string]>, differences: string[] }>, unpaired: number[], compared: number, digest: string | null }>}
 *   `page` is the 1-based page of the lens's deck; `unpaired` lists pages with no match in the full render; `digest` is
 *   what an approval with these differences shown binds (lib/core/lens-drift.mjs `driftDigest`)
 */
async function lensStyleDrift(browser, { css, full, cut }) {
  const pairs = pairSections(full, cut);
  const idx = pairedIndices(pairs);
  const read = async (slides, indices) => {
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setContent(pageHtml(css, slides), { waitUntil: 'domcontentloaded' });
      return await page.evaluate(readSections, indices, CHROME_SELECTOR);
    } finally {
      await page.close();
    }
  };
  const [a, b] = await Promise.all([read(full, idx.full), read(cut, idx.cut)]);
  const r = compareReads(pairs, a, b);
  return { ...r, digest: driftDigest(r.drift) };
}

module.exports = { lensStyleDrift, pairSections, sectionKey };
