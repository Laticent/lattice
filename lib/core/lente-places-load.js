/**
 * lib/core/lente-places-load.js — how a lens's cut finds lib/core/lente-places.mjs. Node, the CLI and the single-file
 * bundles reach it here. The docs site's build replaces this file with a stand-in (docs/astro.config.mjs) that loads
 * the rewrite on demand and answers null until it has (docs/src/lib/lens-places.ts), so it is no boot weight there. The
 * `require` sits in a file of its own so a build can cut it, as lib/core/positional-load.js does.
 */
module.exports = () => require('./lente-places.mjs');
