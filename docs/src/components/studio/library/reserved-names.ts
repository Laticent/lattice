// Shipped names are reserved, per type (2026-09-23-portable-packages.md §3.7).
//
// A saved palette or component is found BY NAME, and the Studio checks the saved shelf
// before the shipped set. So a palette saved as `indaco` re-skinned every deck in the
// workspace that says `palette: indaco`, and a component saved as `kpi` restyled every
// shipped `kpi` slide in any deck that also used it. Finishes already had this guard
// (`RESERVED_FINISH_NAMES`, `safeSaveSlug`); palettes and components did not.
//
// The rule is the finish rule, generalized: a clash is renamed to `<name>-custom`
// and the caller says so. Names are unique PER TYPE: a palette and a component may
// both be called `atrium`, because they never share a namespace.
//
// The reserved lists come from generated catalogs, not a hand-kept copy, so they
// can't drift the way `RESERVED_FINISH_NAMES` once did (it listed five of nine).

import themeNames from '../../../../../lib/core/theme-names.js';
// The stage catalog, not `lib/core/resolve-component.js`: resolve-component is CommonJS
// with a `require`, which the docs DEV server can't serve over /@fs and takes the Studio
// island down with it (astro.config.mjs). The catalog is the same generated manifest set
// (its keys ARE `COMPONENT_NAMES`, pinned by resolve-component.test.js) and a leaf
// `module.exports` the dev shim can default-import.
import STAGE_CATALOG from '../../../../../lib/forms/cell/masthead/stage-catalog.generated.js';
import rename from '../../../../../lib/packages/rename.js';
import { SHIPPED_THEME_NAMES } from '../../../lib/theme-catalog.generated';

/**
 * Every name a saved palette may not take: each palette the engine ships (`-dark` companions and `lattice` included),
 * and the four theme names (lib/core/theme-names.js). A palette called `brand` would read as the look wherever a value
 * alone tells the two apart (the Marp bridge's top `theme:`, the stale-`theme:` rewrite on open), so it is saved as
 * `brand-custom`, as the CLI's `packages add` takes it.
 */
export const RESERVED_PALETTE_NAMES: ReadonlySet<string> = new Set([...SHIPPED_THEME_NAMES, ...(themeNames as { THEME_NAMES: readonly string[] }).THEME_NAMES]);

/** Every component name the engine ships. */
export const RESERVED_COMPONENT_NAMES: ReadonlySet<string> = new Set(Object.keys(STAGE_CATALOG as Record<string, unknown>));

/** The suffix a reserved name gets. The same one finishes use. */
export const RESERVED_SUFFIX = '-custom';

/**
 * The name a saved asset may actually use: `name` itself, or `<name>-custom` when
 * `name` is a shipped name of the same type. Pure; the caller rewrites anything that
 * spells the name (a theme's `@theme`, a component's selectors and skeleton).
 */
export function unreservedName(reserved: ReadonlySet<string>, name: string): string {
	return reserved.has(name) ? `${name}${RESERVED_SUFFIX}` : name;
}

/**
 * Rewrite a component's class selector `.from` to `.to` in its CSS — the kernel in
 * lib/packages/rename.js, shared with the CLI's `lattice packages add`. A component's CSS
 * is scoped by its own class, so a rename that left the selectors alone would save
 * `kpi-custom` whose rules still target `.kpi`.
 */
export const renameComponentSelectors: (css: string, from: string, to: string) => string = rename.renameComponentSelectors;
