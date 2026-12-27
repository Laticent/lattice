/**
 * THE CSS OF THE OBJECTS COMPOSE DRAWS, taken from the engine's stylesheet at build time.
 *
 * Compose draws a pill, spark, avatar, icon, picture or video as the slide does, in a page that does not carry the
 * engine's CSS. `engineObjectCss` picks those rules out of `dist/feybon-min.css`, and tools/build-playground.js ships
 * them inside `esm/inline-editors.js`, the kernels Compose needs before it can draw any object. So there is one copy of
 * the look (the engine's), and the browser never walks the preview frame's 6,450 rules to find it: that walk was about
 * 0.4 s of a phone's main thread just after the Studio looked ready
 * (engineering/decisions/2026-12-27-studio-phone-ready-freeze.md).
 *
 * What the DECK adds (its own `style:`, a saved theme) is not known here; docs/src/lib/compose/pill-sheet.ts reads that,
 * by the same class names, which it takes from this result (`names`).
 */

const { composeCss } = require('../lib/engine/css.js');

/** The class names whose rules Compose copies: the inline objects it draws. */
const NAMES = ['fey-pill', 'fey-spark', 'fey-avatar', 'fey-icon', 'fey-media', 'video-embed', 'video-poster', 'video-play', 'video-provider', 'video-aside'];

/** The pill properties a layout may set from a pill's context (docs/src/lib/compose/pill-context.ts `CONTEXT_PROPS`). */
const CONTEXT_PROPERTIES = ['--fey-pill-bg', '--fey-pill-edge', '--fey-pill-ink'];

/** The wrappers an object rule keeps. One inside any other at-rule (`@layer`, `@scope`) is not copied. */
const KEPT_WRAPPERS = new Set(['media', 'supports', 'container']);

/**
 * @param {string} css a stylesheet
 * @param {ReturnType<typeof import('../lib/core/css-rules.mjs').cssRules>} blocks its blocks
 * @returns {{ names: string[], rules: string[], contextClasses: string[] }}
 *   `rules`: each object rule's text, inside the wrappers it was written in. `contextClasses`: the layouts that color a
 *   pill from where it sits (every `section.<class>` of a rule that sets a pill color and does not name the pill).
 */
function inlineObjectCss(css, blocks) {
  const rules = [];
  const contextClasses = new Set();
  const open = []; // the blocks around the current one, outermost first
  for (const block of blocks) {
    open.length = block.depth;
    const wrappers = open.slice();
    open.push(block);
    if (block.at || wrappers.some((w) => !w.at)) continue; // an at-rule itself, or a rule nested in a style rule (kept with it)
    const selector = css.slice(block.from, block.to);
    if (NAMES.some((n) => selector.includes(n)) && wrappers.every((w) => KEPT_WRAPPERS.has(w.at))) {
      const text = css.slice(block.from, block.close + 1);
      rules.push(wrappers.reduceRight((inner, w) => `${css.slice(w.from, w.to)}{${inner}}`, text));
    }
    if (!selector.includes('fey-pill') && block.decls.some((d) => CONTEXT_PROPERTIES.includes(d.name)))
      for (const m of selector.matchAll(/section((?:\.[\w-]+)+)/g)) for (const c of m[1].split('.').filter(Boolean)) contextClasses.add(c);
  }
  return { names: NAMES, rules, contextClasses: [...contextClasses] };
}

/**
 * The same for the engine's base stylesheet, composed as a preview frame's is: the engine scopes every rule under
 * `article.feybon > section`, and Compose draws each object inside that ancestry (inline-objects.ts `inSlideScope`).
 * @param {string} baseCss `dist/feybon-min.css`
 */
async function engineObjectCss(baseCss) {
  const { cssRules } = await import('../lib/core/css-rules.mjs');
  const css = composeCss({ themeCss: "@import 'feybon';", baseFeybonCss: baseCss });
  return inlineObjectCss(css, cssRules(css));
}

module.exports = { inlineObjectCss, engineObjectCss, CONTEXT_PROPERTIES };
