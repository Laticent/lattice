/**
 * lib/core/positional-load.js — how the engine finds the positional rewrite (lib/core/positional-css.mjs) in a build
 * that carries it.
 *
 * Node, the CLI and the single-file bundles reach the kernel here. The ESM playground build replaces this file with a
 * stand-in whose kernel is installed by its own entry, `esm/positional.js`, which the host loads for a deck that
 * could hold a positional rule (tools/build-playground.js, docs/src/lib/ensure-charts.ts `ensurePositional`). With no
 * kernel loaded, every caller leaves the deck exactly as it was. Keeping the `require` in a file of its own is what
 * lets the build cut it, as with lib/plugins/chart-family/shared/callout-place-load.js.
 */
module.exports = () => require('./positional-css.mjs');
/** True only in the stand-in: the kernel is a separate chunk the host loads (`lib/playground/index.js` `positionalNeeded`). */
module.exports.lazy = false;
