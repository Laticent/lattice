/**
 * lib/plugins/mermaid/mermaid.figure.mjs — the Mermaid plugin's `figure` role (spec/LPM.md §4.9; 0.16-draft): how the
 * Studio's Webpage export (docs/src/components/studio/export/deck-export.js) turns a LIVE diagram into the CLI's
 * `figure-baked` shape, through lib/plugins/figures.generated.mjs, so the export names no plugin.
 *
 * The live shape is the source `<pre>` (tagged `data-lattice-hydrate`) plus a sibling `.mermaid` the browser pass
 * draws into; the export moves the drawn svg into the wrapper this builds, the one the CLI bake splices
 * (shared/baked-figure-tag.mjs). Browser-safe: pure strings, and a root the caller hands in.
 */

import { bakedFigureOpenTag } from './shared/baked-figure-tag.mjs';
import initDirective from './shared/init-directive.js';

// A CommonJS file: default import, then destructure (docs/src/plugins/vite-cjs-lib-dev.test.ts).
const { authorPinsTheme } = initDirective;

export const figure = Object.freeze({
  /**
   * The wrapper for one live figure: the CLI's, pinned (`data-author-theme`) when the author's own directive pins
   * Mermaid's theme, and stamped with `idx`, the fence's place among EVERY Mermaid fence in the document, drawn or not
   * (the order the CLI's bake walks them, shared/render-diagrams.js), not the svg's id number.
   * @param {{ source: string, idx: number }} live  the fence's text (the live `<pre>`) and its place
   */
  openTag: ({ source, idx }) => bakedFigureOpenTag({ name: 'mermaid', pinned: authorPinsTheme(source || ''), idx }),
  /**
   * Finish the drawn root the way the CLI's worker does (shared/render-worker.js): it sets the root's background, which
   * makes the browser re-write the root's whole `style`, and its XMLSerializer declares the xlink namespace. Both ride
   * into the CLI's file.
   * @param {SVGSVGElement} svg
   */
  finishRoot: (svg) => {
    svg.style.backgroundColor = 'transparent';
    svg.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:xlink', 'http://www.w3.org/1999/xlink');
  },
});
