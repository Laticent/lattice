// The second half of workspace-backup-warm.ts: read that file's header first.

/** What a restore adds when the backup holds Library items: the package reader and the checks each item meets. */
export const load = () =>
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

/** This module's own address: its built file names every file `load` needs. */
export const here = import.meta.url;
