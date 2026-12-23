'use strict';
/**
 * The four shipped theme names (`theme:`, engineering/decisions/2026-12-16-vocabulary-rename.md §3.2), as a leaf with no
 * imports, so the package registry and the Studio's reserved-name check can read them without the front-matter reader.
 * A palette may not take one of these names: the Marp bridge, the stale-`theme:` lint and the Studio's rewrite on open
 * tell a look from a palette by its value alone. `lib/core/front-matter-key.js` `DECK_THEMES` holds the same four keys,
 * pinned by test/unit/core/theme-names.test.js.
 */
const THEME_NAMES = Object.freeze(['classic', 'editorial', 'brand', 'minimal']);

module.exports = { THEME_NAMES };
