// Everything `workspace-backup.ts` loads along the way, named here so the warm-up can fetch it ahead of the click and a first
// backup or restore works offline (#4712). `studio-warm.ts` (`warmFilesOf`) reads the file names out of this module's own
// built file and never runs `load` there, so one module holds one list. A new `import()` on either path belongs here, or in
// workspace-restore-warm.ts when only a restore of Library items needs it.
// Two are left out because every visit loads them anyway: `remote-ref` (single-slide-render.ts) and `media-vault`
// (deck-shelf-io.ts).

/** What a backup, and a restore of decks, ask for. The dialog is the Library's door to both. The package writer (`package-zip`) packs the Library, so without
 *  it a backup fails once anything is saved there. The video cleaner belongs here: a restore reads it after it has
 *  rewritten the decks, and drops a clip it cannot clean. The iOS save gives the file its name on an iPhone or iPad. */
export const load = () =>
	Promise.all([
		import('./BackupRestoreDialog'),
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


/** This module's own address: its built file names every file `load` needs. */
export const here = import.meta.url;
