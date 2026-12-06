/**
 * lib/core/export-canvas.js — which canvas an export renders on, decided once for the CLI and the Studio.
 *
 * The rule: an export renders on the canvas the deck declares (`size:`) unless the author asks for another one at
 * export time. `--size NAME` (CLI) and the export panel's Resolution (Studio) are that ask; `--size deck` says "the
 * deck's own" out loud, for scripts that want to be explicit. The deck's own `size:` is never rewritten on disk.
 *
 * A 4K deck is the same slides on nine times the pixels, and the pixels are what make the files big. Measured on a
 * 52-slide deck of 21 photos, the same deck as HD vs 4K:
 *
 *   PDF   5.95 MB vs  9.41 MB   (1.6x)     PPTX  13.7 MB vs 27.5 MB   (2.0x)
 *
 * Until 2026-12-05 a 4K deck exported PDF, PowerPoint and LibreOffice at HD by default. That broke the deck's own
 * contract: line weights are not slide-relative yet (followups.d/3304-p1-slide-relative-lines.md), so a 4K deck laid
 * out on 1280x720 drew its borders 3x heavier than its goldens. The owner's decision: honor `size:` by default, and
 * tell the author the cost instead (`cost4k`). The Studio keeps its own HD default by asking for `hd` explicitly.
 *
 * A LEAF: no `require`, pure. The rewrite itself is `withSize` (lib/core/sizes.js).
 */

/** The formats whose file size follows the canvas. */
const RASTER_FORMATS = Object.freeze(['pdf', 'pptx', 'odp']);

/** Measured 4K-over-HD file size, per format (one 52-slide photo deck, 2026-10-25; the panel and the CLI say "typically"). */
const FOUR_K_FACTOR = Object.freeze({ pdf: 1.6, pptx: 2, odp: 2 });

const is4k = (name) => String(name ?? '').trim().toLowerCase() === '4k';

/**
 * @param {{ deckSize?: string, requested?: string, format: string }} p
 *   `deckSize` is the deck's own `size:`; `requested` is what the author chose at export time (`--size`, or the panel).
 * @returns {{ size: string|null, cost4k: number|null }}  `size` is the canvas to render on, or null to keep the deck's
 *   own. `cost4k` is the typical 4K-over-HD file-size factor when a 4K deck exports a raster format at 4K because
 *   nobody asked otherwise (the CLI says so, with `--size hd` as the way down); null otherwise.
 */
function exportCanvas({ deckSize, requested, format }) {
  const asked = String(requested ?? '').trim();
  if (asked && asked.toLowerCase() !== 'deck') return { size: asked, cost4k: null };
  const cost4k = !asked && RASTER_FORMATS.includes(format) && is4k(deckSize) ? FOUR_K_FACTOR[format] : null;
  return { size: null, cost4k };
}

module.exports = { RASTER_FORMATS, FOUR_K_FACTOR, is4k, exportCanvas };
