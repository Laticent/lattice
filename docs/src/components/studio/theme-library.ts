// The Studio theme library — a thin wrapper over the SHARED Workbench asset
// store (asset-store.js, IndexedDB `lattice-workbench`) and the canonical
// `themeAsset` record shape (theme-core). REUSE, DON'T REINVENT (HARD RULE #15):
// a theme you derive + save in the Studio's Foundry lands in the SAME library
// the Workbench's Theme Studio saves into, so the two surfaces share one shelf
// rather than each keeping a private silo.
//
// The persistence + record shapes are the trusted cores; this module only maps
// between the asset record and the Studio's view model, and degrades gracefully
// when IndexedDB is unavailable (private mode / SSR / jsdom) so a read never
// throws — it just returns an empty shelf.

import { deleteAsset, listAssets, putAsset } from '@/components/studio/library/asset-store.js';
import type { PackageCarry } from '@/components/studio/library/package-carry';
import { RESERVED_PALETTE_NAMES, unreservedName } from '@/components/studio/library/reserved-names';

// Loaded ON DEMAND (2026-08-17 loading audit §9.2). StudioShell imports this module
// EAGERLY, and `theme-core.generated.js` is an esbuild __commonJS registry — importing
// one export pulls all 7 `lib/palette/*` modules, so a static import here kept the whole
// core on the cold path even after mastro.ts and component-library.ts were converted.
// This was the THIRD eager importer; the first pass missed it and the changelog claimed
// theme-core had come off the eager path when it had not. `themeAsset` is only called
// while SAVING a theme, which is a user action.
type ThemeCore = typeof import('@/playground/theme-core.generated.js');
let themeCoreLoad: Promise<ThemeCore> | null = null;
export function loadThemeCore(): Promise<ThemeCore> {
	if (!themeCoreLoad) themeCoreLoad = import('@/playground/theme-core.generated.js');
	return themeCoreLoad;
}

/** A saved theme as the Studio uses it (render with `extraTheme={name,css}`). */
export type StudioTheme = {
	id: string;
	name: string; // lowercase slug — the engine theme name
	label: string; // human-facing name
	css: string; // the serialized palettes/*.css
	essentials: Record<string, string> | null; // the 10 picked colors (for re-editing)
	/** The per-token nudges pinned on top of the derivation, and the categorical ramp
	 *  it was derived through. Both are needed to REPRODUCE `css` from `essentials`;
	 *  without them a saved theme reloads as a different theme from the one saved. */
	overrides: Record<string, unknown> | null;
	rampStrategy: string | null;
	/** What an imported package carried that this record does not model — its manifest
	 *  and any role files — so exporting it again writes the same files
	 *  (engineering/decisions/2026-09-23-portable-packages.md §3.1). */
	pkg?: PackageCarry;
	/** When the record was last saved: the Library's sort key. */
	addedAt?: number;
	/** `'imported'` when the record arrived from a package (.zip / .lattice), absent when it was
	 *  made here. Absent also on a record saved before this field existed, so the Library only
	 *  ever claims "Imported", never "made here". */
	origin?: 'imported';
};

// The asset record as asset-store persists it (themeAsset shape).
type ThemeAssetRecord = { id: string; name: string; label?: string; text?: string; essentials?: Record<string, string> | null; overrides?: Record<string, unknown> | null; rampStrategy?: string | null; pkg?: PackageCarry; addedAt?: number; origin?: 'imported' };

/**
 * Turn arbitrary text into a valid engine theme slug (`^[a-z][a-z0-9-]*$`), or
 * '' when nothing usable remains (caller falls back to a derived name). Mirrors
 * the Workbench's slugify so the two libraries agree on naming.
 */
export function slugify(text: string): string {
	const s = String(text || '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.replace(/^[^a-z]+/, ''); // a theme name must START with a letter
	// Trim again AFTER truncation so a cut that lands on a hyphen can't leave a
	// trailing '-'.
	return s.slice(0, 40).replace(/-+$/, '');
}

function toStudioTheme(a: ThemeAssetRecord): StudioTheme {
	return { id: a.id, name: a.name, label: a.label || a.name, css: a.text || '', essentials: a.essentials ?? null, overrides: a.overrides ?? null, rampStrategy: a.rampStrategy ?? null, ...(a.pkg ? { pkg: a.pkg } : {}), ...(a.addedAt ? { addedAt: a.addedAt } : {}), ...(a.origin ? { origin: a.origin } : {}) };
}

/**
 * Save a derived theme to the shared library. `name` is preferred when it's
 * already a valid slug (Foundry's content-hash name always is); otherwise we
 * slug the label, then fall back to the given name. Re-saving the same name
 * UPDATES in place (asset-store keys on kind+name) rather than piling up dupes.
 * Resolves to the stored Studio theme; rejects if the store is unavailable.
 *
 * `id` PINS THE RECORD, and is what makes editing a saved theme safe. Without it
 * the store finds the record to update by NAME — so renaming while editing looks
 * like a save and is really a create: the edited theme lands as a second record
 * and every deck saying `palette: <old name>` still points at the untouched first
 * one. Pass the id you loaded and the same record is rewritten whatever the name
 * becomes. Omit it and the name-keyed behavior above is unchanged, which is what
 * every save-a-new-theme caller wants.
 */
export async function saveStudioTheme(input: { id?: string; name: string; label: string; essentials: Record<string, string>; css: string; overrides?: Record<string, unknown>; rampStrategy?: string; pkg?: PackageCarry; origin?: 'imported' }, opts?: { historyLabel?: string }): Promise<StudioTheme> {
	// The invariant the feature rests on: the stored record name MUST equal the
	// name the CSS was serialized under (its `@theme <name>`), or the engine
	// registers the theme under the CSS name while the deck renders by record name
	// → a blank, unthemed render. The caller already serialized `css` under
	// `input.name`, so TRUST it when it's a valid slug; only fall back (to the
	// label slug, then a stamped form) when it isn't.
	const wanted = /^[a-z][a-z0-9-]*$/.test(input.name) ? input.name : slugify(input.label) || `theme-${slugify(input.name) || 'studio'}`;
	// A SHIPPED name is reserved: a saved `indaco` would re-skin every deck that says
	// `palette: indaco`. The clash saves as `indaco-custom`, and the `@theme` directive is
	// rewritten to match, for the invariant above. The caller compares the returned
	// name with the one it asked for and says so.
	const name = unreservedName(RESERVED_PALETTE_NAMES, wanted);
	const core = await loadThemeCore();
	const css = name === wanted ? input.css : core.renameThemeDirective(input.css, name);
	const asset = core.themeAsset({ name, label: input.label, essentials: input.essentials, css, overrides: input.overrides, rampStrategy: input.rampStrategy });
	const withPkg = { ...asset, ...(input.pkg ? { pkg: input.pkg } : {}), ...(input.origin ? { origin: input.origin } : {}) };
	const stored = (await putAsset(input.id ? { ...withPkg, id: input.id } : withPkg, opts)) as ThemeAssetRecord;
	return toStudioTheme(stored);
}

/** Every saved theme, newest first. Returns [] when the store is unavailable. */
export async function listStudioThemes(): Promise<StudioTheme[]> {
	try {
		const rows = (await listAssets('palette')) as ThemeAssetRecord[];
		return rows.map(toStudioTheme);
	} catch {
		return [];
	}
}

/** Remove a saved theme by id (no-op if the store is unavailable). */
export async function deleteStudioTheme(id: string): Promise<void> {
	try {
		await deleteAsset(id);
	} catch {
		/* unavailable — non-fatal */
	}
}
