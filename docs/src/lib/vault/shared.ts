// The ONE storage vault a tab opens, shared by every caller: the Studio's photos, decks and narration, and the library
// pages that speak (Cadenza, Suono) through voice-model.js. Two vaults in one tab would mean two workers and two startup
// scans over the same files. Here, below every caller's layer (docs/src/lib, layer 10), so the playground's narration
// store can reach it without importing the Studio (engineering/decisions/2026-10-11-codebase-structure.md). Moved from
// docs/src/components/studio/media-vault.ts by vault slice 2b; media-vault.ts re-exports it as `studioVault`.
//
// The vault itself is imported on first use, so no eager bundle carries it (check:route-budget).
//
// In the desktop app the one vault is the `Lattice/` folder on disk (`desktop.ts`, vault slice 10a), and on its first run
// it copies in every file of the browser vault this app used before; that browser vault stays as the backup.
import { isDesktop } from '../host.js';
import type { VaultHandle } from './types';

const codeOf = (err: unknown): string | undefined => (err as { code?: string } | null)?.code;

/** The one vault this tab's Studio shares. Opened on first use; null where the browser cannot hold one. */
let vaultP: Promise<VaultHandle | null> | null = null;
/** Which IndexedDB factory `vaultP` was opened over: a test that swaps `indexedDB` gets a fresh vault. */
let openedOver: IDBFactory | undefined;

/** Tests only: pin what `studioVault()` resolves (null = a host with no vault), or `undefined` to open normally. */
let pinned: Promise<VaultHandle | null> | undefined;
export function pinSharedVault(v: VaultHandle | null | undefined): void {
	pinned = v === undefined ? undefined : Promise.resolve(v);
}

/** How long after the vault opens its startup scan waits: past the first slide's reads. */
export const SCAN_AFTER_MS = 10_000;
/** How often an open tab sweeps the vault's Trash, when idle (core.ts, THE TRASH): purges what passed its 7 days. */
export const PURGE_EVERY_MS = 60 * 60_000;

export function sharedVault(): Promise<VaultHandle | null> {
	if (pinned) return pinned;
	if (isDesktop()) {
		vaultP ??= import('./desktop-open').then((m) => m.openFolderVault({ purgeEveryMs: PURGE_EVERY_MS })).catch((err) => {
			// No fallback to the browser vault: two vaults would split the decks between them. The next call tries again.
			console.warn('lattice: the Lattice folder did not open', (err as Error)?.message ?? err);
			vaultP = null;
			return null;
		});
		return vaultP;
	}
	const idb = typeof indexedDB === 'undefined' ? undefined : indexedDB;
	if (vaultP && openedOver === idb) return vaultP;
	openedOver = idb;
	// The startup scan re-hashes every file saved since it last ran: about 1.3 s on a phone after importing 40 photos,
	// all before the first slide could read one (#3644). So the vault opens at once, a read checks its own bytes until
	// the scan has run, and the vault runs the scan itself SCAN_AFTER_MS after it opens, when the browser is idle
	// (core.ts, A LATER SCAN).
	vaultP = import('./index')
		.then((m) => m.openBrowserVault({ scan: 'later', scanAfterMs: SCAN_AFTER_MS, purgeEveryMs: PURGE_EVERY_MS }))
		.catch((err) => {
			// `unavailable` is a host that cannot hold a vault; the Studio keeps storing bytes in rows there.
			// Anything else (a chunk that failed to load included) is a real failure, and the next call tries again.
			// A real failure is said: a tab without its vault keeps its decks apart from the other tabs' (#4252).
			if (codeOf(err) !== 'unavailable') {
				console.warn('lattice: the storage vault did not open', (err as Error)?.name, (err as Error)?.message ?? err);
				vaultP = null;
			}
			return null;
		});
	return vaultP;
}
