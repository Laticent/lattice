/**
 * lib/export/lens-guard.js — THE #2053 CHECK for a lens export (engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §12; issue #2053).
 *
 * A lens export drops slides. The cut rewrites the rules that pick a slide by its place (`section:nth-of-type(3)`) to
 * the places its slides take (lib/core/lente-cut.mjs); deck CSS the rewrite does not answer (`section[id="3"]`,
 * `:is(section) + :is(section)`, an escape, a `--css` sheet, a `<style>` on a left-out slide) still lands on a different
 * slide: a hidden sentence shows in the sent file, a confidential mark disappears. No comparison of text or markup sees it, because the markup of every kept
 * slide is the same on both sides; only what a browser COMPUTES changes. So this renders both decks in a real browser and
 * compares, element by element, what a reader would see of each kept slide.
 *
 * WHAT IT COMPARES, per element of a kept slide: `display`, `visibility`, `opacity`, the box's size, and what `::before`
 * and `::after` draw. Only the engine's own position numbers fold there: every digit on the page-number and progress
 * chrome, and elsewhere the value of an element's positional attribute (a numbered divider's `data-lat-section`), since a
 * number that changes from 7 to 3 there is the export working, not a leak. A figure deck CSS draws is compared as written.
 * Likewise the size of a box the engine sizes from the page's position (the page number, the progress track) is not
 * compared.
 *
 * WHICH LAYOUT IT VOUCHES FOR. It reads the slides as the HTML export lays them out: every section a sibling under one
 * parent. The PDF puts each slide in its own subtree, so a rule that picks a slide by its neighbor (`section + section`)
 * reaches no PDF page (measured 2026-12-23: on a six-slide deck it drew on HTML slides 3, 4 and 6 and on no PDF page),
 * while a rule that picks by place lands alike in both (lib/engine/positional.js). For those two shapes the check can
 * therefore refuse a difference a PDF does not have, but not miss one. It does not vouch for what draws only in print
 * (`@media print`, `@page`), and it cannot see a CSS counter that runs across slides: the browser reports `content` as
 * `counter(n)`, not its value (followups.d/4509-p2-lens-check-cannot-read-counters.md).
 *
 * HOW SLIDES PAIR. A kept slide's markup is the same in both renders except what the engine numbers by position (the
 * section's `id`, its page stamps, its description's id); with those removed, each kept section matches its section in
 * the full render, in order (the engine's positional classes are removed too, so a slide whose positional rule no longer
 * reaches it pairs and is compared). A section with no match (an agenda the engine fills from the slides that are there) is the
 * engine's own position effect and is reported as `unpaired`, not compared.
 *
 * Measured cost (2026-12-13, this container, PR #4137): about 0.6 s on a 38-slide deck and 1.6 s on a 232-slide deck,
 * against exports of 15 s and 65 s; the owner was asked whether to run it on every export (default: yes).
 */

const { mapStyleBlocks } = require('../core/pane-css.js');
const { sanitizeStyleText } = require('../core/sanitize-style-text.js');



/** Attributes the engine sets by position, removed before two sections' markup is compared. */
const POSITIONAL_ATTRS = /\s(?:id|data-lat-section|data-lattice-slide|data-lattice-pagination(?:-total)?|aria-describedby|aria-labelledby|data-page|data-pagination|data-progress)="[^"]*"/g;
/** The page number the engine writes into the footer (`<span class="lat-pagination">3</span>`). */
const PAGE_NUMBER = /<span class="lat-pagination">[^<]*<\/span>/g;
/** A description or label element's id, which the engine numbers by slide (`lat-desc-3`). */
const POSITIONAL_IDS = /\b(lat-(?:desc|label|title)-)\d+\b/g;

/** Chrome the engine draws from a slide's position (a section's progress dots, a divider's "2 of 5" marker). Neither
 *  holds a nested `<div>`, so each runs from its opening tag to the next `</div>`. */
const POSITIONAL_CHROME_OPENERS = ['<div class="tile-progress', '<div class="divider-marker'];

/** `html` with every positional chrome element removed: a scan, so no regex backtracks on a long section (#32). */
function withoutPositionalChrome(html) {
  let out = html;
  for (const open of POSITIONAL_CHROME_OPENERS) {
    for (let at = out.indexOf(open); at !== -1; at = out.indexOf(open, at)) {
      const next = out[at + open.length];
      if (next !== '"' && next !== ' ') {
        at += open.length;
        continue;
      }
      const end = out.indexOf('</div>', at);
      if (end === -1) break;
      out = out.slice(0, at) + out.slice(end + 6);
    }
  }
  return out;
}
/** The same chrome, skipped by the in-page walk. */
const CHROME_SELECTOR = '.tile-progress, .tile-progress *, .divider-marker, .divider-marker *';

/** The classes the engine stamps on a slide for the positional rules it earns (lib/engine/positional.js): always after a
 *  space, or the whole `class` when the slide earns only those. They follow the slide's place, so a kept slide carries
 *  different ones in the lens's deck; left in, the slide would not pair, and a leak would go uncompared. */
const POSITION_CLASSES = / class="lattice-pos-[^"]*"| lattice-pos-[a-z0-9]+/g;

/** `html` with each `<style>` element's text emptied: a lens's cut rewrites the rules that pick a slide by its place to
 *  the places its slides take (lib/core/lente-cut.mjs), so the slide holding the sheet would not pair. What a sheet DOES
 *  is what the in-page walk compares. Through the one `<style>` walk (lib/core/pane-css.js `mapStyleBlocks`), which
 *  scans the text itself, not a lower-cased copy, and runs an unclosed `<style>` to the end as the browser does. */
function withoutStyleText(html) {
  return mapStyleBlocks(html, () => '');
}

/** One section's markup with what the engine numbers by position removed. */
function sectionKey(html) {
  return withoutPositionalChrome(withoutStyleText(String(html))).replace(POSITIONAL_ATTRS, '').replace(POSITION_CLASSES, '').replace(POSITIONAL_IDS, '$1#').replace(PAGE_NUMBER, '<span class="lat-pagination">#</span>').replace(/--progress:[^;"]*;?/g, '');
}

/**
 * Pair each cut section with its section in the full render: the next full section, in order, with the same key.
 * @param {string[]} full @param {string[]} cut
 * @returns {Array<number | null>} for each cut section, its full index, or null when it has none
 */
function pairSections(full, cut) {
  const fk = full.map(sectionKey);
  const out = [];
  let at = 0;
  for (const c of cut) {
    const key = sectionKey(c);
    let j = at;
    while (j < fk.length && fk[j] !== key) j++;
    if (j < fk.length) {
      out.push(j);
      at = j + 1;
    } else out.push(null);
  }
  return out;
}

/** The page a render is compared in: the export's own stylesheet (through the one style sanitizer, HARD RULE #22: a
 *  `</style>` in author CSS must not end the element), the slides, and no script. */
function pageHtml(css, slides) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${sanitizeStyleText(css)}</style></head><body><main id="deck">${slides.join('\n')}</main></body></html>`;
}

/** In the page: what a reader sees of each listed top-level section, one string per element. */
function readSections(indices, chrome) {
  const secs = [...document.querySelectorAll('#deck > section')];
  const SKIP_SIZE = '.lat-pagination, .lat-progress, [class*="progress"]';
  // The attributes the engine numbers by position and a pseudo-element can draw (`attr(data-lat-section)` on a numbered
  // divider's heading, `attr(data-lattice-pagination)`). Defined here: this function runs in the page.
  const NUMBERED = ['data-lat-section', 'data-lattice-pagination', 'data-lattice-pagination-total', 'data-page', 'data-pagination', 'data-progress'];
  return indices.map((i) => {
    const s = secs[i];
    if (!s) return null;
    return [s, ...[...s.querySelectorAll('*')].filter((el) => !el.matches(chrome))].map((el) => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      // What a pseudo-element draws, with only the engine's own position numbers folded: a numbered divider that reads
      // "02" in the full deck and "01" in the lens is the export working. On the page-number and progress chrome every
      // digit folds; elsewhere only the digits of the element's own positional attributes, as a whole number, so deck
      // CSS that draws a figure by position (`section + section h1::after { content: "$9,800,000" }`) is compared as
      // written (engineering/decisions/2026-12-11-lente-deck-state-machine.md §12, closed out 2026-12-23).
      const own = NUMBERED.map((a) => el.getAttribute(a)).filter((v) => v && /^\d+$/.test(v));
      // Only the engine's own page-number and progress chrome: `[class*="progress"]` in SKIP_SIZE also matches a deck's
      // progress chart and an author's class, whose figures are compared.
      const chromeNumber = el.matches('.lat-pagination, .lat-progress');
      const draws = (p) => {
        const c = getComputedStyle(el, p).content;
        if (chromeNumber) return c.replace(/\d+/g, '#');
        return own.reduce((out, v) => out.replace(new RegExp(`(?<!\\d)${v}(?!\\d)`, 'g'), '#'), c);
      };
      const size = el.matches(SKIP_SIZE) ? '-' : `${Math.round(r.width)}x${Math.round(r.height)}`;
      const name = el === s ? 'section' : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/)[0]}` : '');
      return `${name}|display:${cs.display}|visibility:${cs.visibility}|opacity:${Number(cs.opacity).toFixed(2)}|size:${size}|before:${draws('::before')}|after:${draws('::after')}`;
    });
  });
}

/** The fields of one element string that differ, as `field: full → cut`. */
function fieldDiff(a, b) {
  const fa = a.split('|');
  const fb = b.split('|');
  const out = [];
  for (let k = 1; k < Math.max(fa.length, fb.length); k++) {
    if (fa[k] === fb[k]) continue;
    const name = (fa[k] || fb[k]).split(':')[0];
    out.push(`${name}: ${(fa[k] || '').slice(name.length + 1)} → ${(fb[k] || '').slice(name.length + 1)}`);
  }
  return `${fa[0]}: ${out.join(', ')}`;
}

/**
 * Compare what a reader sees of each kept slide in the full deck and in the lens's deck.
 * @param {{ newPage(): Promise<any> }} browser a Puppeteer browser (the export's own)
 * @param {{ css: string, full: string[], cut: string[] }} decks the export's stylesheet, and each render's top-level
 *   section strings, in order
 * @returns {Promise<{ drift: Array<{ page: number, differences: string[] }>, unpaired: number[], compared: number }>}
 *   `page` is the 1-based page of the lens's deck; `unpaired` lists pages with no match in the full render
 */
async function lensStyleDrift(browser, { css, full, cut }) {
  const pairs = pairSections(full, cut);
  const fullIdx = pairs.filter((p) => p !== null);
  const cutIdx = pairs.map((p, i) => (p === null ? -1 : i)).filter((i) => i >= 0);
  const read = async (slides, idx) => {
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setContent(pageHtml(css, slides), { waitUntil: 'domcontentloaded' });
      return await page.evaluate(readSections, idx, CHROME_SELECTOR);
    } finally {
      await page.close();
    }
  };
  const [a, b] = await Promise.all([read(full, fullIdx), read(cut, cutIdx)]);
  const drift = [];
  cutIdx.forEach((ci, k) => {
    const fa = a[k] || [];
    const fb = b[k] || [];
    const differences = [];
    for (let e = 0; e < Math.max(fa.length, fb.length); e++) if (fa[e] !== fb[e]) differences.push(fa[e] && fb[e] ? fieldDiff(fa[e], fb[e]) : 'the slide holds different elements');
    if (differences.length) drift.push({ page: ci + 1, differences });
  });
  return { drift, unpaired: pairs.map((p, i) => (p === null ? i + 1 : 0)).filter(Boolean), compared: cutIdx.length };
}

module.exports = { lensStyleDrift, pairSections, sectionKey };
