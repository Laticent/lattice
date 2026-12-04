/**
 * lib/plugins/math/shared/katex-limits.mjs — THE ONE DECLARATION of what a formula may ask KaTeX for.
 *
 * Two places apply them, so every typeset of the math plugin's KaTeX carries them (Mermaid's diagram labels use
 * Mermaid's own KaTeX, which these do not reach: followups.d/3666-p2-mermaid-katex-limits.md):
 *
 *   math.render.js     the slide renderer passes them on every call, so the CLI's walled KaTeX
 *                      (lib/plugins/host-katex-wall.js) gets them. The wall also caps memory, stack and time.
 *   katex-provider.js  the browser bundle applies them last on every call, so the engine's stub
 *                      (lib/engine/katex-browser-stub.js) and the Studio's compose preview
 *                      (docs/src/lib/compose/math-draw.ts) cannot widen them. A browser has no wall, so these
 *                      options are its only bound.
 *
 * Issue #3666 §4.1 point 3.
 *
 *   maxSize    the largest size, in em, a formula may set by hand (`\rule`, `\kern`, `\hspace`, `\raisebox`…). KaTeX
 *              clamps a larger one to this; its default is no limit, so `\rule{1000000em}{1em}` drew a box a million
 *              em wide.
 *   maxExpand  how many macro expansions one formula may run. Past it KaTeX stops with a parse error. KaTeX's
 *              default is 1000; the declared value is lower.
 *   trust      off: `\href`, `\url`, `\includegraphics`, `\htmlClass` and the like render as inert error text. Off is
 *              KaTeX's default today; declaring it keeps a future default from turning it on.
 *
 * MEASURED HEADROOM (2026-12-04, KaTeX 0.18.2): every formula that renders in a tracked `.md` (125 distinct typesets
 * across 3736 files, the galleries and examples included) renders byte-identical at maxSize 1.5 and maxExpand 6. The
 * values below leave 13× and 80× room for an author's own macros and spacing. The hostile cases in
 * `math.fixtures.md` hold them to account.
 */
export const KATEX_LIMITS = Object.freeze({ maxSize: 20, maxExpand: 500, trust: false });
