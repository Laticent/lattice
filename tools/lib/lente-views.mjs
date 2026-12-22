/**
 * A deck's slides as the engine cuts them, for the dev scripts in tools/. Lente's views do the cutting
 * (lib/core/lente-host.mjs), so a script never splits a deck on its own `---` regex: those missed `***`, took a `---`
 * inside a fence for a break and read the front matter as a slide (followups.d/4119, spine §9 slice 6).
 *
 * - `writtenSlides`: the WRITTEN view. Every slide the author wrote, hidden ones included, front matter left out. A
 *   heading split stays inside its slide. Use it to read or rebuild a deck's source slide by slide.
 * - `pageSlides`: the PAGES view. One text per page the deck renders, in order: hidden slides left out, a slide the
 *   engine splits on its headings cut into its parts. Use it when the output is indexed by page.
 * - `partSlides`: every PART of every written slide, hidden ones included, trimmed (`partTexts` in lente-host): a
 *   slide the engine splits on its headings cut into its parts, nothing left out. Use it to read every slide the author wrote at the grain the engine renders,
 *   as a census does (the cut lib/core/section-source-split.js made, until it moved to test/helpers on 2026-12-21).
 * - `splitDeck`: the front matter as written (fences included) and the written slides, to rebuild a deck from them.
 * - `firstBreak`: where the first slide ends, to splice a slide in after it.
 * - `joinSlides`: written slides back into a deck body, one `---` between each.
 */
import { pages } from '@laticent/lente';
import { deckBodyStart, openDeck, partTexts } from '../../lib/core/lente-host.mjs';

/** @param {string} text @returns {string[]} */
export function writtenSlides(text) {
  const doc = openDeck(text);
  return doc.units.map((_, i) => doc.unitText(i));
}

/** @param {string} text @returns {string[]} */
export function pageSlides(text) {
  const doc = openDeck(text);
  return pages(doc).map((p) => {
    const i = doc.indexOf(p.slide);
    const parts = doc.units[i].parts;
    return doc.unitText(i).slice(parts[p.part], parts[p.part + 1]);
  });
}

/** @param {string} text @returns {string[]} */
export function partSlides(text) {
  return partTexts(text);
}

/** @param {string} text @returns {{ front: string, slides: string[] }} */
export function splitDeck(text) {
  return { front: text.slice(0, deckBodyStart(text)), slides: writtenSlides(text) };
}

/**
 * The offset of the line break just before the deck's first slide break (`\n---`, `\n***`), so `text.slice(at)`
 * starts at that break; -1 when the deck is one written slide.
 * @param {string} text @returns {number}
 */
export function firstBreak(text) {
  const { units } = openDeck(text);
  return units.length > 1 ? units[0].end - 1 : -1;
}

/**
 * Written slides back into a body, joined on `\n---\n` as the source writes them. A slide keeps the line break before
 * its break, so one ending on a blank line gives that break back; one that does not (a deck's last slide) keeps its
 * text, so the line above a `---` never reads as a setext heading.
 * @param {string[]} slides @returns {string}
 */
export function joinSlides(slides) {
  return slides.map((s) => (s.endsWith('\n\n') ? s.slice(0, -1) : s)).join('\n---\n');
}
