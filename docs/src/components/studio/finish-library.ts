// The Studio finish library — a thin wrapper over the SHARED Workbench asset store
// (asset-store.js, IndexedDB `lattice-workbench`), the same shelf the theme +
// component libraries use. REUSE, DON'T REINVENT (HARD RULE #15): a finish you
// design + save in the Finish faculty lands beside your saved palettes and
// components, survives a reload, and becomes pickable in the Inspector Finish menu
// (where its CSS is injected into the deck preview + its class applied — the
// consumption loop). Degrades gracefully when IndexedDB is unavailable (private
// mode / SSR / jsdom) so a read never throws — it just returns an empty shelf.

import { deleteAsset, listAssets, putAsset } from '@/components/studio/library/asset-store.js';
import type { PackageCarry } from '@/components/studio/library/package-carry';
// A DEFAULT import: the built-in finishes module is CommonJS, and the docs dev server only interops
// a default import off a CommonJS leaf (docs/src/plugins/vite-cjs-lib-dev.mjs).
import builtinFinishes from '../../../../lib/finishes/builtin-finishes.generated.js';
import finishAxes from '../../../../lib/finishes/finish-axes.js';
import { coerceRecipe, type FinishRecipe, generateFinishCss } from './finish-generate';

const { BUILTIN_FINISHES } = builtinFinishes;

/** A saved finish as the Studio uses it (render with its CSS via DeckPreview's
 *  extraCss + the `finish finish-<name>` class). */
export type StudioFinish = {
	id: string;
	name: string; // lowercase slug — the `finish-<name>` class fragment
	label: string; // human-facing name
	css: string; // the generated `section.finish.finish-<name> { … }` rule
	recipe: FinishRecipe; // the structured layer recipe (for re-editing)
	/** What an imported package carried that this record does not model (its manifest,
	 *  its recipe file's exact text), so exporting it again writes the same files. */
	pkg?: PackageCarry;
	/** When the record was last saved: the Library's sort key. */
	addedAt?: number;
	/** `'imported'` when the record arrived from a package (.zip / .lattice), absent when it was
	 *  made here. Absent also on a record saved before this field existed, so the Library only
	 *  ever claims "Imported", never "made here". */
	origin?: 'imported';
};

// The asset record asset-store persists. `kind:'finish'` keeps it in its own lane
// (listAssets filters by kind), beside 'palette' and 'component'.
type FinishAssetRecord = { id: string; kind: 'finish'; name: string; label?: string; text?: string; recipe?: unknown; addedAt?: number; pkg?: PackageCarry; origin?: 'imported' };

// The CSS is REGENERATED from the recipe on every read, not taken from the stored text. A
// finish's CSS is always the generator's output for its recipe (the save path discards
// whatever it is handed), so this changes nothing for a record saved today — and it means
// a finish saved before a generator fix (the print face's BOTTOM-LAYER RULE, base.finish.css)
// gets the fix without being re-saved. The stored text is kept only for a record with no
// recipe, which the generator cannot rebuild.
function toStudioFinish(a: FinishAssetRecord): StudioFinish {
	const recipe = coerceRecipe(a.recipe);
	return { id: a.id, name: a.name, label: a.label || a.name, css: a.recipe ? generateFinishCss(a.name, recipe) : a.text || '', recipe, ...(a.pkg ? { pkg: a.pkg } : {}), ...(a.addedAt ? { addedAt: a.addedAt } : {}), ...(a.origin ? { origin: a.origin } : {}) };
}

// Names a saved finish must NOT shadow: every built-in finish + the other
// `finish:`-register / engine reserved words. A saved finish that resolved to one
// of these would collide with a built-in `section.finish-<name>` rule (or the
// `finish-preview` specimen / `no-finish` opt-out) — so we namespace it instead.
//
// THE HARM, because it is not cosmetic. `StudioShell` injects a saved finish's CSS
// whenever a deck's `finish:` matches its name, and the saved rule is
// `section.finish.finish-<name>` (0,2,1) against the shipped `section.finish-<name>`
// (0,1,1) — so the user's finish OUTSPECIFIES the built-in. Name one "Nimbus" and every
// deck in the workspace saying `finish: nimbus` — an ordinary use of the SHIPPED
// built-in finish — silently renders your finish instead.
//
// This list carried five built-in finishes while nine ship. `nimbus`, `loom`, `savile` and
// `gallery` are all in `resolve-finish.js`'s FINISH_REGISTER, all have a
// `section.finish-<name>` rule in `base.finish.css`, and all four are offered in the
// faculty's own "Start from preset" row — so the likeliest way to hit this was to start
// from one and keep its name. `builtin-finish-parity.test.ts` now derives the built-in finish half
// from the engine so the two cannot drift again.
export const RESERVED_FINISH_NAMES: ReadonlySet<string> = new Set([
	// every built-in finish, from the finish packages (lib/finishes/) — no longer retyped here
	...BUILTIN_FINISHES.map((p) => p.name),
	'clean', 'sketch', 'sketch-headings', 'none', 'preview', // register + engine reserved
	// the `finish:` key's strength and mask words (and the paint layer's class): a finish named `clear` would share the
	// `finish-clear` class with the mask (lib/finishes/finish-axes.js)
	...(finishAxes as { RESERVED_FINISH_AXIS_WORDS: readonly string[] }).RESERVED_FINISH_AXIS_WORDS,
]);

/** Turn arbitrary text into a valid finish slug, or '' when nothing usable remains. */
export function slugify(text: string): string {
	return String(text || '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 40)
		.replace(/-+$/, '');
}

/** A slug guaranteed not to shadow a built-in: a reserved collision is namespaced
 *  with a `-custom` suffix (so `atrium` saves as `atrium-custom`), keeping a user
 *  finish from masking a built-in finish's `section.finish-<name>` rule. */
export function safeSaveSlug(text: string): string {
	const s = slugify(text);
	if (!s) return '';
	return RESERVED_FINISH_NAMES.has(s) ? `${s}-custom` : s;
}

/**
 * Save a designed finish to the shared library. Re-saving the same name UPDATES in
 * place (asset-store keys on kind+name) rather than piling up duplicates. The
 * recipe is persisted so a saved finish reloads with its layer stack intact for
 * re-editing. Resolves to the stored Studio finish; rejects if the store is
 * unavailable.
 *
 * `id` PINS THE RECORD, and is what makes editing a saved asset safe: without it
 * the store finds the record to update by NAME, so renaming while editing lands the
 * edit as a SECOND record and leaves every deck pointing at the untouched first one.
 * Pass the id you loaded and the same record is rewritten whatever the name becomes.
 * Omit it and the name-keyed behavior above is unchanged.
 */
export async function saveStudioFinish(input: { id?: string; name: string; label?: string; css: string; recipe: FinishRecipe; pkg?: PackageCarry; origin?: 'imported' }, opts?: { historyLabel?: string }): Promise<StudioFinish> {
	// safeSaveSlug namespaces a reserved-name collision so a saved finish can never
	// shadow a built-in finish (e.g. `atrium` → `atrium-custom`); empty → a timestamp.
	const name = safeSaveSlug(input.name) || `finish-${Date.now().toString(36)}`;
	// REGENERATE the CSS for the final slug so the `section.finish.finish-<name>`
	// selector always matches the stored `name` — even when the slug was namespaced
	// (a caller's pre-generated CSS would carry the unsafe slug and never resolve).
	const css = generateFinishCss(name, input.recipe);
	const record: FinishAssetRecord = {
		id: '', // asset-store assigns one (or reuses the existing id for kind+name)
		kind: 'finish',
		name,
		label: input.label || name,
		text: css,
		recipe: input.recipe,
		addedAt: Date.now(),
		...(input.pkg ? { pkg: input.pkg } : {}),
		...(input.origin ? { origin: input.origin } : {}),
	};
	// asset-store's putAsset replaces the empty id with a generated/looked-up one.
	const { id: _drop, ...rest } = record;
	const stored = (await putAsset((input.id ? { ...rest, id: input.id } : rest) as unknown as FinishAssetRecord, opts)) as FinishAssetRecord;
	return toStudioFinish(stored);
}

/** Every saved finish, newest first. Returns [] when the store is unavailable. */
export async function listStudioFinishes(): Promise<StudioFinish[]> {
	try {
		const rows = (await listAssets('finish')) as FinishAssetRecord[];
		return rows.map(toStudioFinish);
	} catch {
		return [];
	}
}

/** Remove a saved finish by id (no-op if the store is unavailable). */
export async function deleteStudioFinish(id: string): Promise<void> {
	try {
		await deleteAsset(id);
	} catch {
		/* unavailable — non-fatal */
	}
}
