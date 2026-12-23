/**
 * The default palette: the one a deck renders in when nothing names a theme (no `--palette`, no
 * `LATTICE_PALETTE`, no front-matter `palette:`). The CLI chain (`resolve-palette.js`), the
 * deck-settings table, the default CSS bundle, the Marp export kit, the Studio export and the
 * Playground's fallback all read it, so a theme-less deck renders in one palette on every path.
 * The docs site's own chrome palette (`docs/src/lib/site-chrome.ts`) is still a separate literal.
 *
 * The owner set cuoio as the default (2026-12-04, #1895). Dependency-free on purpose: the docs site
 * bundles it into the browser.
 */
const DEFAULT_PALETTE = 'cuoio';

module.exports = { DEFAULT_PALETTE };
