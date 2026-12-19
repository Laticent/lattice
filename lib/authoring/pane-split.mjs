/**
 * lib/authoring/pane-split.mjs
 *
 * WHERE A PANES SLIDE SPLITS, and the deck geometry that decides it. lint-core.js reads these for its pane and capacity
 * rules and re-exports `paneSplitLine` / `paneStarts`; the Studio's pane map (docs/src/components/studio/pane-pages.ts)
 * imports this module directly. One source, so the lint, the map and the render cannot disagree about where a slide
 * ends (lib/core/pane-spec.js `arrangePanes`, the call the engine makes). Its own module so the map no longer loads the
 * 256 KB lint core at the Studio's boot (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4).
 *
 * Pure and fs-free. ESM, so docs/src can import it (docs/src/plugins/vite-cjs-lib-dev.mjs admits only CommonJS leaves);
 * lint-core.js `require`s it, as it does lib/core/slide-boundaries.mjs.
 */

import paneSpec from '../core/pane-spec.js';
import sizes from '../core/sizes.js';
import { deckFrontMatter } from '../core/slide-boundaries.mjs';
import PANE_LINT from './pane-lint.generated.js';

const { arrangePanes, mayHavePanes, splitPaneMarkdown } = paneSpec;
const { sizeFor } = sizes;

/**
 * The `size:` FRONT-MATTER directive's raw value, or undefined.
 *
 * Scoped to the leading `---` block, exactly as the emulator scopes its own
 * extraction (lattice.js: "so a `size:` in prose / a code block can't
 * trip it"). A whole-source scan reads a YAML sample inside a fenced block as
 * the deck's size — and since this now drives per-family CAPACITY budgets, not
 * just one autosplit warning, that would retune every threshold in the deck off
 * a code listing.
 */
function deckSizeName(source) {
  const head = deckFrontMatter(source);
  if (!head) return undefined;
  const fm = source.slice(0, head.end);
  // The LAST `size:` wins, as it does in the engine's front-matter read: a deck that writes the
  // key twice renders at the second, and a lint (or the Studio's pane map) reading the first
  // would plan for a size the deck is not.
  const all = [...fm.matchAll(/^size[ \t]*:[ \t]*["']?([\w:/.-]+)/gm)];
  return all.length ? all[all.length - 1][1] : undefined;
}

/** True when the deck renders on a 16:9 stage (the default, with no `size:`). */
function isSixteenNine(source) {
  const name = deckSizeName(source);
  if (!name) return true;
  const { width, height } = sizeFor(name);
  const a = parseFloat(width) / parseFloat(height);
  return Number.isFinite(a) && Math.abs(a - 16 / 9) < 0.02;
}

/**
 * The adaptive family a deck renders into ('wide'|'square'|'tall'|'strip').
 * Derived from the deck's resolved geometry — the same registry the renderer
 * resolves against, classified by the same boundaries the engine and runtime
 * stamp with (lib/adaptive/families.js). An unregistered `size:` resolves to the
 * hd default, hence 'wide'; `lint:deck` reports the unknown name separately.
 */
function deckFamily(source) {
  const name = deckSizeName(source);
  if (!name) return 'wide';
  const { width, height } = sizeFor(name);
  const w = parseFloat(width);
  const h = parseFloat(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || h <= 0) return 'wide';
  const a = w / h;
  // Mirrors FAMILIES in lib/adaptive/families.js (min exclusive, max inclusive).
  if (a > 1.05) return 'wide';
  if (a > 0.9) return 'square';
  if (a > 0.5) return 'tall';
  return 'strip';
}

/**
 * Where the engine splits a panes slide into two slides (lib/core/panes.js `installPaneSplit`):
 * the 0-based line of `slide` that starts the second page — its second pane marker — or -1 when
 * the slide renders as one. `source` is the whole deck, for its size. The Studio's slide index
 * (docs/src/components/studio/pane-pages.ts) cuts its ranges here, so the caret, the rail and the
 * preview count the slides the engine renders.
 */
function paneSplitLine(slide, source) {
  if (!mayHavePanes(slide)) return -1;
  const split = splitPaneMarkdown(slide, PANE_LINT.spec);
  if (!split) return -1;
  if (deckFamily(source) !== 'wide') return split.panes[1].line;
  const arranged = arrangePanes(PANE_LINT.spec, split.panes.map((p) => p.cls), split.layout);
  return arranged.as === 'split' ? split.panes[1].line : -1;
}

/** The 0-based lines of `slide` where its two panes start (a marker, or a `###` on a marker-less
 *  `columns` / `rows` slide), or `[]` when it has no panes — for the Studio, which places a caret
 *  against them (docs/src/components/studio/pane-pages.ts). */
function paneStarts(slide) {
  if (!mayHavePanes(slide)) return [];
  const split = splitPaneMarkdown(slide, PANE_LINT.spec);
  return split ? split.panes.map((p) => p.line) : [];
}

export { deckFamily, deckSizeName, isSixteenNine, paneSplitLine, paneStarts };
