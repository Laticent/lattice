// The ONE storage vault a tab opens, shared by every caller: the Studio's photos, decks and narration, and the library
// pages that speak (Cadenza, Suono) through voice-model.js. Two vaults in one tab would mean two workers and two startup
// scans over the same files. Here, below every caller's layer (docs/src/lib, layer 10), so the playground's narration
// store can reach it without importing the Studio (engineering/decisions/2026-10-11-codebase-structure.md). Moved from
// docs/src/components/studio/media-vault.ts by vault slice 2b; media-vault.ts re-exports it as `studioVault`.
//
// The vault itself is imported on first use, so no eager bundle carries it (check:route-budget).
import type { BrowserVault } from './browser';

const codeOf = (err: unknown): string | undefined => (err as { code?: string } | null)?.code;

/** The one vault this tab's Studio shares. Opened on first use; null where the browser cannot hold one. */
let vaultP: Promise<BrowserVault | null> | null = null;
/** Which IndexedDB factory `vaultP` was opened over: a test that swaps `indexedDB` gets a fresh vault. */
let openedOver: IDBFactory | undefined;

/** Tests only: pin what `studioVault()` resolves (null = a host with no vault), or `undefined` to open normally. */
let pinned: Promise<BrowserVault | null> | undefined;
export function pinSharedVault(v: BrowserVault | null | undefined): void {
	pinned = v === undefined ? undefined : Promise.resolve(v);
}

export function sharedVault(): Promise<BrowserVault | null> {
	if (pinned) return pinned;
	const idb = typeof indexedDB === 'undefined' ? undefined : indexedDB;
	if (vaultP && openedOver === idb) return vaultP;
	openedOver = idb;
	vaultP = import('./index')
		.then((m) => m.openBrowserVault())
		.catch((err) => {
			// `unavailable` is a host that cannot hold a vault; the Studio keeps storing bytes in rows there.
			// Anything else (a chunk that failed to load included) is a real failure, and the next call tries again.
			if (codeOf(err) !== 'unavailable') vaultP = null;
			return null;
		});
	return vaultP;
}
