// Which vault this host opens: the `Lattice/` folder in the desktop app (`desktop-open.ts`, vault slice 10a), the
// browser vault everywhere else. Here, inside the vault's lazy chunk, so the choice adds nothing to the website's eager
// bundle (check:route-budget); the desktop code is a further chunk only the desktop app loads.
import { isDesktop } from '../host.js';
import { openBrowserVault } from './browser';
import type { OpenOptions } from './core';
import type { VaultHandle } from './types';

export async function openHostVault(opts: Partial<OpenOptions> & { purgeEveryMs: number }): Promise<VaultHandle> {
	if (isDesktop()) return (await import('./desktop-open')).openFolderVault({ purgeEveryMs: opts.purgeEveryMs });
	return openBrowserVault(opts);
}
