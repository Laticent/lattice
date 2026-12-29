// Everything `workspace-backup.ts` loads along the way, fetched ahead of the click so a first backup or restore works
// offline (studio-warm.ts, #4712). A new `import()` on either path belongs in one of these lists.
// Two are left out because every visit loads them anyway: `remote-ref` (single-slide-render.ts) and `media-vault`
// (deck-shelf-io.ts).

/** Load what a backup, and a restore of decks, ask for. The package writer (`package-zip`) packs the Library, so without
 *  it a backup fails once anything is saved there. The video cleaner belongs here: a restore reads it after it has
 *  rewritten the decks, and drops a clip it cannot clean. The iOS save gives the file its name on an iPhone or iPad. */
export const warmBackup = () =>
	Promise.all([
		import('./workspace-backup'),
		import('jszip'),
		import('./chat-engine'),
		import('./download-ios.js'),
		import('./import-gate'),
		import('./package-zip'),
		import('./video-scrub'),
		import('../../../../lib/packages/json-guard.js'),
		import('../../../../lib/packages/zip-read.js'),
	]);

/** Load what a restore adds when the backup holds Library items: the package reader and the checks each item meets. */
export const warmLibraryRestore = () =>
	Promise.all([
		import('./library/import-parsed'),
		import('./library/reserved-classes'),
		import('./library/gallery-gate'),
		import('@/playground/packages-core.generated.js'),
		import('@/playground/theme-core.generated.js'),
		import('@/playground/layout-core.generated.js'),
		import('../../../../lib/packages/plugin-css.mjs'),
		import('../../../../lib/core/code-syntax.mjs'),
	]);
