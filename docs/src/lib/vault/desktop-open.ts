// Opens the desktop vault over the app's Tauri commands, copying the browser vault in on the first run. Split from
// desktop.ts so its unit tests import no browser vault, and loaded only in the desktop app (shared.ts), so the
// website's bundles never carry it.
import { vaultHost } from '../platform.js';
import { type DesktopVault, openDesktopVault } from './desktop';

/** `purgeEveryMs` comes from shared.ts, which imports this module on demand: importing it back would be a cycle. */
export async function openFolderVault(opts: { purgeEveryMs: number }): Promise<DesktopVault> {
	const commands = vaultHost();
	if (!commands) throw new Error('vault: not the desktop app');
	const vault = await openDesktopVault({
		commands,
		purgeEveryMs: opts.purgeEveryMs,
		copyFrom: async () => {
			// The browser vault this app used before the folder: copied from, never changed, so it stays as the backup.
			const { openBrowserVault } = await import('./browser');
			try {
				return await openBrowserVault({ scan: 'later', channel: null });
			} catch (err) {
				// No browser storage at all (`unavailable`): nothing to copy. Anything else: the next start tries again.
				if ((err as { code?: string } | null)?.code === 'unavailable') return null;
				throw err;
			}
		},
	});
	if (vault.copied && !vault.copied.done) {
		// One notice; the browser copy is untouched and the next start resumes the copy.
		const { notify } = await import('../notify');
		notify('Some files did not reach your Lattice folder yet.');
	}
	return vault;
}
