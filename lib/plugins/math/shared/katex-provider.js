/**
 * Lattice KaTeX provider — browser entry (bundled to
 * docs/public/playground/lattice-katex.js by tools/build-katex-provider.js).
 *
 * The real ~78.5KB-gzip KaTeX library, split out of lattice-playground.js
 * (tools/build-playground.js aliases the `katex` import there to
 * lib/engine/katex-browser-stub.js instead) so decks without math never pay
 * for it. Loaded on demand, as a classic <script>, by
 * docs/src/lib/render-engine.ts's renderMarkdown() — the same on-demand
 * <script>-injection idiom docs/src/lib/load-engine.ts uses for the main
 * engine bundle — only when a source pre-scan (the math plugin's `detect`, lib/plugins/math/math.syntax.mjs)
 * finds `$…$` / `$$…$$` syntax. Self-registers into the stub's closure via
 * `window.__latticeRegisterKatex`, so math.js's already-installed renderer
 * rules pick up the real KaTeX the next time they run — no re-render needed.
 */

// The math plugin's own copy (lib/plugins/math/vendor/), the build the CLI typesets with.
import katex from '../vendor/katex/katex.min.js';
import { KATEX_LIMITS } from './katex-limits.mjs';

// THE BROWSER'S BOUND. Every math-plugin typeset in a browser goes through this object, the engine's stub and the
// Studio's compose preview alike, and a browser has no wall, so the limits are applied HERE, last, where no caller's
// `renderToString` options can widen them. The rest of the library (`version`, `render`…) is reached through the
// prototype unbounded; no caller uses it. Held by test/unit/plugins/katex-browser-limits.test.js.
const bounded = Object.create(katex);
bounded.renderToString = (src, options) => katex.renderToString(src, { ...options, ...KATEX_LIMITS });

if (typeof window !== 'undefined') {
  window.__latticeRegisterKatex?.(bounded);
  // The same build, for the Studio's own realm: Compose draws math in its editor and previews it in a panel
  // (docs/src/lib/compose/math-draw.ts). The engine's stub also adopts it from here when the stub starts after this
  // script ran (the host requires its walls lazily, so the register call above can find no stub yet).
  window.__latticeKatex = bounded;
  // A flag (rather than requiring callers to re-check __latticeRegisterKatex's
  // side effect) so render-engine.ts's loader has an unambiguous ready signal.
  window.__latticeKatexReady = true;
}
