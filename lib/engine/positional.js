/**
 * lib/engine/positional.js — the engine's half of lib/core/positional-css.mjs: a slide picked by its place in the deck
 * carries the answer as a class, so every page it is rendered into agrees (the plan on #4461, S1).
 *
 * Two steps, one per side of the markdown-it pass:
 *   1. `installPositionMark` adds a core rule, pushed after every other, that gives each slide section a marker class
 *      `lattice-pos-@N` (N its authored place among the deck's sections: hidden slides and split pages count, as the
 *      section `id` counts them). It runs only when the render asked for it (`env.positional`), so a deck with nothing
 *      positional renders exactly the bytes it rendered before. The class writers before it all keep the list they find.
 *   2. `applyPositional` rewrites the deck's in-slide `<style>` blocks (lib/core/pane-css.js `mapStyleBlocks`, which
 *      writes each changed block back through `sanitizeStyleText`), reads the front matter's `style:` for the rules it
 *      holds (the export pastes that sheet and rewrites it the same way, lib/export/author-css.js), and turns each marker
 *      into the classes its slide earns. A marker that earns none is removed.
 *
 * A surface that renders one slide of a deck (the Studio's live frame) passes the slide's authored place as
 * `page.at` / `page.of`, so the slide alone earns what it earns in its deck.
 */
const loadPositional = require('../core/positional-load.js');
const { wantsPositional } = require('../core/positional-gate.js');
const { mapStyleBlocks } = require('../core/pane-css.js');
const { readGlobalStyle } = require('../core/front-matter-style.js');
const { frontMatterMatch } = require('../core/front-matter-fence.mjs');

const MARK = 'lattice-pos-@';
/** @param {import('markdown-it')} md */
function installPositionMark(md) {
  md.core.ruler.push('lattice_position_mark', (state) => {
    // A build that loads the rewrite on demand and has not got it marks nothing: the deck renders as before.
    if (!state.env?.positional || !loadPositional()) return;
    const page = state.env.page;
    for (const token of state.tokens) {
      if (token.type !== 'lattice_slide_open') continue;
      const own = Number(token.attrGet('id')) || (token.meta?.latticeSlide ?? 0) + 1;
      const total = token.meta?.latticeSlideTotal ?? 1;
      const at = page && Number.isInteger(page.at) ? page.at + own - 1 : own;
      const of = page && Number.isInteger(page.of) ? page.of : total;
      token.attrJoin('class', `${MARK}${at}of${of}`);
    }
  });
}

/**
 * Rewrite the deck's in-slide `<style>` blocks and give each marked slide its classes.
 * @param {string} html the rendered deck
 * @param {string} source the deck as written (front matter included)
 */
function applyPositional(html, source) {
  if (!html.includes(MARK)) return html;
  const { rewritePositional, positionClasses } = loadPositional();
  /** @type {Array<[boolean, number, number]>} */
  const predicates = [];
  let out = mapStyleBlocks(html, (css) => {
    const r = rewritePositional(css);
    predicates.push(...r.predicates);
    return r.css;
  });
  const fm = frontMatterMatch(String(source ?? ''))?.[1];
  if (fm) predicates.push(...rewritePositional(readGlobalStyle(fm)).predicates);
  // Only a slide's own open tag is touched, and in it only the marker: text, code and an author's own `class` elsewhere
  // that happen to spell `lattice-pos-@…` are the author's (the checker's finding). A slide always carries its component's
  // class, so the marker follows a space; a marker that earns nothing leaves no class and no stray space.
  const classes = (at, of) => positionClasses(predicates, Number(at), Number(of));
  const stamp = (tag) =>
    tag
      .replace(/ class="lattice-pos-@(\d+)of(\d+)"/, (_, at, of) => {
        const c = classes(at, of);
        return c ? ` class="${c}"` : '';
      })
      .replace(/ lattice-pos-@(\d+)of(\d+)/, (_, at, of) => {
        const c = classes(at, of);
        return c ? ` ${c}` : '';
      });
  // A forward walk over the `<section` open tags (no pattern that could rescan an unclosed one).
  let res = '';
  let at = 0;
  for (let i = out.indexOf('<section', 0); i >= 0; i = out.indexOf('<section', at)) {
    const end = out.indexOf('>', i);
    if (end < 0) break;
    res += out.slice(at, i) + stamp(out.slice(i, end + 1));
    at = end + 1;
  }
  return res + out.slice(at);
}

module.exports = { installPositionMark, applyPositional, wantsPositional };
