/**
 * lib/core/export-layout-passes.js
 *
 * THE LAYOUT PASSES AN EXPORT BAKES, in order, one list for both hosts (HARD RULE #1). The runtime runs these on a live
 * deck; an export that strips the runtime runs them once on its own page, so the file carries their writes:
 *
 *   1. equalizeCardTags   every card tag on a slide takes one size (lib/core/card-tag-equalize.js)
 *   2. liftCoverText      a split cover that runs into its footer moves its subtitle and lede on (lib/core/cover-lift.js)
 *   3. settleRunPlacement a split run's body pages share one top (lib/core/run-placement.js)
 *
 * The CLI injects `EXPORT_LAYOUT_PASSES_SRC` into its export page (lattice.js `equalizeCardTagsInPage`); the Studio's
 * Webpage export runs `runExportLayoutPasses` in its bake frame (docs/src/components/studio/export/deck-export.js). The
 * Studio ran only the first, so a split page's `--run-offset` / `--run-pad` (and the browser's re-serialization of its
 * style) reached the CLI's file and not the Studio's (docs/e2e/player-host-parity.spec.ts, the `auto-split` and
 * `cover-paginate` corpus decks).
 *
 * Each pass returns how many writes it made; a settled page writes nothing, so a repeat is a no-op.
 */
const { equalizeCardTags } = require('./card-tag-equalize');
const { liftCoverText } = require('./cover-lift');
const { settleRunPlacement } = require('./run-placement');

const EXPORT_LAYOUT_PASSES = Object.freeze([equalizeCardTags, liftCoverText, settleRunPlacement]);

/** Run every pass on `doc`, in order; the total number of writes. */
function runExportLayoutPasses(doc) {
  let writes = 0;
  for (const pass of EXPORT_LAYOUT_PASSES) writes += Number(pass(doc)) || 0;
  return writes;
}

/** The same passes as one injectable expression of `document`, for a page the CLI drives (each kernel is self-contained). */
const EXPORT_LAYOUT_PASSES_SRC = EXPORT_LAYOUT_PASSES.map((pass) => `(Number((${pass.toString()})(document)) || 0)`).join(' + ');

module.exports = { EXPORT_LAYOUT_PASSES, runExportLayoutPasses, EXPORT_LAYOUT_PASSES_SRC };
