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

// The host's bounds for this plugin's output kind, lowered to what its manifest asks (lib/core/content-policy.js
// `libraryLimits`, projected by tools/build-plugin-registry.js). Never raised.
import { LIBRARY_LIMITS } from '../../limits.generated.mjs';
// The math plugin's own copy (lib/plugins/math/vendor/), the build the CLI typesets with.
import katex from '../vendor/katex/katex.min.js';

const LIMITS = LIBRARY_LIMITS.math;

// THE BROWSER'S BOUND. Every math-plugin typeset in a browser goes through this object, the engine's stub and the
// Studio's compose preview alike, and a browser has no wall, so the limits are applied HERE, last, where no caller's
// `renderToString` options can widen them. The rest of the library (`version`, `render`…) is reached through the
// prototype unbounded; no caller uses it. Held by test/unit/plugins/katex-browser-limits.test.js.
const bounded = Object.create(katex);
bounded.renderToString = (src, options) => katex.renderToString(src, { ...options, ...LIMITS });

if (typeof window !== 'undefined') {
  window.__latticeRegisterKatex?.(bounded);
  // The engine's stub adopts the build from here when the stub starts after this script ran (the host requires its
  // walls lazily, so the register call above can find no stub yet).
  window.__latticeKatex = bounded;
  // The host's ready signal for a plugin's browser library (the manifest's `assets.library`), keyed by library, so the
  // Studio's one loader (docs/src/lib/ensure-plugin-libraries.ts) polls a flag it never names.
  (window.__latticeLibraryReady ??= {}).katex = true;
}
