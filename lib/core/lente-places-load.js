/**
 * lib/core/lente-places-load.js — how a lens's cut finds lib/core/lente-places.mjs. Node, the CLI and the single-file
 * bundles reach it here. The docs site's build replaces this file with a stand-in that answers null
 * (docs/astro.config.mjs), because its Studio shows no deck's own CSS yet (followups.d/2388-p2): the cut is kept as it
 * is there. The `require` sits in a file of its own so a build can cut it, as lib/core/positional-load.js does.
 */
module.exports = () => require('./lente-places.mjs');
