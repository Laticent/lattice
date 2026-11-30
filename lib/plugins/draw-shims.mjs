/**
 * lib/plugins/draw-shims.mjs — the stand-ins a page installs for the libraries its embedding page draws for it.
 *
 * A preview frame whose parent offers a draw host (docs/src/lib/preview-draw-host.ts) loads no figure library. For a
 * plugin whose figures the runtime draws itself (`render.exec.hydrate: "pass"`), the plugin supplies an object with the
 * library's global's shape that sends the work to the host; the plugin host installs it where the library would have
 * landed (`host-browser.mjs` `ensureLibrary`). The runtime asks this file by plugin name, so it names no plugin itself, and neither
 * does the table: the registry build writes it from the manifests that declare `draw.shim` (`<name>.draw-shim.mjs`).
 */
import { DRAW_SHIMS } from './draw-shims.generated.mjs';

/**
 * The stand-in for a plugin's library global, or null when the plugin has none (it then loads its library as always).
 * `css` is the CSS reader (lib/core/css-tokens.js) a stand-in reads style text with: a plugin reaches shared code only
 * through what its host hands it.
 */
export function drawShimFor(name, host, doc, css) {
  return Object.hasOwn(DRAW_SHIMS, name) ? DRAW_SHIMS[name](host, doc, css) : null;
}
