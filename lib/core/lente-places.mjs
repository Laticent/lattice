/**
 * lib/core/lente-places.mjs — a lens's cut keeps each slide's place in the full deck (the plan on #4461, S2;
 * engineering/decisions/2026-12-22-positional-css.md §3). lib/core/lente-cut.mjs calls it through
 * lib/core/lente-places-load.js, so a build that never shows a deck's own CSS (the docs site's Studio, which renders none
 * yet: followups.d/2388-p2) carries none of it. Pure and fs-free.
 */
import { openDoc, rendered } from '@laticent/lente';
import deckStyles from './deck-styles.js';
import { paneSplitLine } from './pane-split.mjs';
import positionalGate from './positional-gate.js';
import loadPositional from './positional-load.js';

/**
 * The cut with every rule that picks a slide by its place (`section:nth-of-type(4)`) rewritten to the places its slides
 * take in the cut: a slide keeps the look its place in the full deck gave it (the plan on #4461, S2). A place is a page
 * as the engine counts it: hidden slides, and a heading split's and a pane split's pages, included (Lente's `rendered`,
 * with the pane rule the CLI's page check uses). The full deck's page 4, the lens's second, takes `section:is(:nth-of-type(2))`; a rule whose
 * pages the lens leaves out takes `section:not(*)`, which picks none. The engine then stamps the cut's places
 * (lib/engine/positional.js).
 *
 * Left as it is: a cut that keeps every slide in place, a deck with no such rule, a build that has not loaded the
 * rewrite, and a cut where the lens's own size or split pages a kept slide differently from the full deck (which page
 * would a rule on its second page mean?). A rule the rewrite refuses is left as written too. Whatever is left as
 * written, the #2053 check compares what it does.
 * @param {string} cut @param {readonly number[]} places each cut slide's full-deck slide (1-based), 0 when composed
 * @param {import('./lente-host.mjs').DeckDoc} doc the full deck
 * @param {object} adapter the cut's own adapter (lib/core/lente-cut.mjs `latticeCutAdapter`), to page the cut
 */
export function withFullDeckPlaces(cut, places, doc, adapter) {
  if (places.length === doc.units.length && places.every((p, k) => p === k + 1)) return cut;
  const kernel = positionalGate.wantsPositional(cut) && loadPositional();
  if (!kernel) return cut;
  const full = pagesBySlide(doc);
  const lens = pagesBySlide(openDoc(adapter, cut));
  if (!full || !lens || lens.length !== places.length) return cut;
  const total = full.flat().length;
  /** @type {Array<[number, number]>} each cut page's full-deck page (0 when composed), with the cut page's number */
  const pairs = [];
  for (let k = 0; k < places.length; k++) {
    const from = places[k] ? full[places[k] - 1] : [];
    if (places[k] && from.length !== lens[k].length) return cut;
    for (let j = 0; j < lens[k].length; j++) pairs.push([places[k] ? from[j] : 0, lens[k][j]]);
  }
  const replace = (/** @type {[boolean, number, number]} */ pred) => {
    const qs = pairs.filter(([p]) => p && kernel.matches(pred, p, total)).map(([, q]) => `:nth-of-type(${q})`);
    return qs.length ? `:is(${qs.join(',')})` : ':not(*)';
  };
  return deckStyles.rewriteDeckStyles(cut, () => (css) => kernel.rewritePositional(css, { replace }).css);
}

/** Each slide's page numbers in `doc`, in order, as the engine numbers its sections: hidden slides count (Lente's
 *  `rendered`, not `pages`, which leaves them out). Null when a page names a slide `doc` does not hold: no page is
 *  booked to another slide, and the caller leaves the cut as written. */
function pagesBySlide(doc) {
  const text = doc.text;
  const index = new Map(doc.units.map((u, i) => [u.id, i]));
  /** @type {number[][]} */
  const out = doc.units.map(() => []);
  const list = rendered(doc, { pieces: (u) => (paneSplitLine(u, text) >= 0 ? 2 : 1) });
  for (let n = 0; n < list.length; n++) {
    const at = index.get(list[n].slide);
    if (at === undefined) return null;
    out[at].push(n + 1);
  }
  return out;
}

