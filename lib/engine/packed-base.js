/**
 * lib/engine/packed-base.js: the names a host registers the packed base under.
 *
 * A build can put `dist/feybon.css` through css.js `packBase` ahead of time. A host then registers the result like any
 * stylesheet, and the engine composes its `live` sheets from it (themes.js `cssFor`) instead of packing the base in the page.
 * PACKED_BASE is the plain one. PACKED_PANE_BASE also carries the pane twins of every layout.
 *
 * The colon keeps both out of a theme's reach: neither `@theme` nor an `@import 'name'` can spell it. Its own module, so the
 * docs site's fetcher shares the names without carrying the engine.
 */
module.exports = { PACKED_BASE: 'feybon:packed', PACKED_PANE_BASE: 'feybon:packed-panes' };
