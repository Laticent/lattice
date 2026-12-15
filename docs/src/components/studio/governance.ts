// Privacy & Data — the Workspace tab that surfaces every store the Studio writes
// to in this browser and lets the user clear it, per-category or all at once. Same
// "one module knows the keys" split as studio-store.ts / workspace-backup.ts: this
// is the one place that knows what "your data" means, so WorkspaceSheet stays a
// thin renderer over these stats + actions.
//
// Five categories, five different storage mechanisms:
//   · Decks           localStorage, lattice-studio-* (studio-store.ts owns it), plus
//                     IndexedDB for versions (checkpoint-store.ts) and chats (chat-store.ts)
//   · Library assets  IndexedDB, lattice-workbench   (asset-store.js owns it); a photo's or
//                      video's bytes in the storage vault (media-vault.ts): OPFS, or IndexedDB
//                      lattice-vault-blobs where OPFS is refused, indexed in lattice-vault
//   · Move backup      the zip the move into the vault made (media-vault-move.ts), in the vault
//   · AI keys          localStorage, lattice-db-or-* and lattice-db-<provider>-key
//                      (lib/openrouter-key.js owns them; disconnectAllProviders removes the
//                      OpenRouter key and every direct provider key)
//   · Downloaded models  Cache Storage — WebLLM / Transformers.js cache their model
//                        weights there themselves; Lattice owns no key for it, so
//                        this targets every Cache Storage entry that ISN'T ours
//   · Cache            Cache Storage, lattice-v1-{pages,assets,fonts} (sw.js owns it)
//   · Narration audio  IndexedDB, lattice-narration (narration-store.js owns it) — the
//                      synthesized read-aloud clips Present keeps on the device so a
//                      rehearsed deck presents instantly and without re-billing
//
// Settings/preferences (handle style, validation, language, onboarding…) are
// deliberately NOT part of any Privacy & Data action — this clears data, not prefs.

import { deleteAsset, listAssets } from '@/components/studio/library/asset-store.js';
import { clearAllSessions, crashReportStats } from '@/lib/crash-sentinel';
import { clearClips, clipStats } from '@/playground/narration-store.js';
import { disconnectAllProviders } from './api-key';
import { chatsSettled, hydrateAllChats, lastChatClear } from './chat-store';
import { checkpointsSettled, hydrateCheckpoints, lastCheckpointClear } from './checkpoint-store';
import { type LocalStorageUse, localStorageUse } from './local-quota';
import { formatBytes } from './reference-doc';
import { clearAllDecks, deckContentStats, deckVaultSettled } from './studio-store';

// Cache Storage names this SITE owns — kept in sync BY HAND with the PAGES/
// ASSETS/FONTS names in docs/public/sw.js (its VERSION-derived `lattice-${VERSION}-*`
// convention). Everything else in Cache Storage on this origin is a library's own
// model-weight cache, which is what "Downloaded models" targets and "Cache"
// deliberately leaves alone (and vice versa). Exported so governance.test.ts can
// assert this literal still matches sw.js's VERSION — sw.js's own comment says
// VERSION bumps whenever the caching strategy changes, and nothing else enforces
// the two staying in sync; a silent drift would misclassify every cache entry.
export const SITE_CACHE_PREFIX = 'lattice-v1-';
// The retired Drawing Board's IndexedDB. Its owning module was deleted with the route
// (2026-07-03-studio-succession.md P5), which left the database live on the origin with no
// code able to see or remove it — while this panel's "Delete everything" claimed to erase
// everything it manages. Deleting it is the only operation we still offer on it; the decks
// inside are NOT imported (no importer shipped), so this is a real erase, not a migration.
const RETIRED_DB = 'lattice-drawing-board';

async function cacheNames(): Promise<string[]> {
	if (typeof caches === 'undefined') return [];
	try {
		return await caches.keys();
	} catch {
		return [];
	}
}

/**
 * Aggregate byte size across a set of Cache Storage buckets — a model download
 * can be several hundred MB to 1GB+, so this is worth the real read rather than
 * a rough estimate. Prefers each cached response's `content-length` header
 * (the common case — fetch preserves it); falls back to materializing the
 * blob only when a response was stored without one. Best-effort throughout: a
 * single unreadable entry never blocks the rest of the count.
 */
async function cacheBytes(names: string[]): Promise<number> {
	if (typeof caches === 'undefined') return 0;
	let total = 0;
	for (const name of names) {
		try {
			const cache = await caches.open(name);
			for (const request of await cache.keys()) {
				try {
					const res = await cache.match(request);
					if (!res) continue;
					const len = res.headers.get('content-length');
					total += len ? Number(len) || 0 : (await res.clone().blob()).size;
				} catch {
					/* one unreadable entry doesn't sink the total */
				}
			}
		} catch {
			/* a cache that vanished mid-read (or a locked-down browser) — skip it */
		}
	}
	return total;
}

export type GovernanceStats = {
	decks: { count: number; bytes: number };
	library: { count: number; bytes: number };
	models: { count: number; bytes: number };
	siteCache: { count: number; bytes: number };
	narration: { count: number; bytes: number };
	/** The backup the move into the storage vault made (media-vault-move.ts), or null when there is none. */
	moveBackup: { bytes: number } | null;
	/** How full this browser's localStorage allowance is: deck text and settings share it, and a deck
	 *  edit stops saving when it fills. The tab warns past `LOCAL_WARN_AT` (local-quota.ts). */
	local: LocalStorageUse;
	/** True while any deck's text is still in localStorage (vault slice 3 moves it to the vault). Only then does a full
	 *  localStorage stop deck edits saving, which is what the Privacy & Data warning says. */
	decksInLocal: boolean;
	/** Sum of every category's bytes above — OpenRouter carries no size (it's a
	 *  credential, not stored content), so it's the only one left out. */
	totalBytes: number;
};

/** One read of every category's stat line, for Settings › Storage and backup on open. */
export async function loadGovernanceStats(): Promise<GovernanceStats> {
	// The Decks row counts checkpoints from the IndexedDB cache, so it must be filled first.
	// A failed read leaves the stats approximate (the decks this page opened), as they were before a
	// failed whole-store read rejected; the backup is what must refuse to run without them.
	await hydrateCheckpoints().catch(() => undefined);
	// The same for chats (chat-store.ts): a failed read leaves the stat short, never blocked.
	await hydrateAllChats().catch(() => undefined);
	const [deck, assets, names, narration, moveBackup] = await Promise.all([
		Promise.resolve(deckContentStats()),
		listAssets().catch(() => []),
		cacheNames(),
		clipStats().catch(() => ({ count: 0, bytes: 0 })),
		import('./media-vault-move').then((m) => m.preMoveBackup()).catch(() => null),
	]);
	let libraryBytes = 0;
	try {
		for (const a of assets) {
			// A photo's bytes are its Blob, which JSON.stringify writes as `{}`: sized by JSON a 2 MB photo
			// counted as nothing, in the one panel that exists to show what is using storage.
			const blob = (a as { blob?: unknown }).blob;
			const data = (a as { data?: unknown }).data;
			// A photo whose bytes are in the storage vault (media-vault.ts) carries their size as `bytes`.
			const inVault = typeof (a as { vault?: unknown }).vault === 'string';
			if (inVault) libraryBytes += (Number((a as { bytes?: unknown }).bytes) || 0) + JSON.stringify(a).length;
			else if (blob instanceof Blob) libraryBytes += blob.size + JSON.stringify({ ...a, blob: undefined }).length;
			else if (data instanceof ArrayBuffer) libraryBytes += data.byteLength + JSON.stringify({ ...a, data: undefined }).length;
			else libraryBytes += JSON.stringify(a).length;
		}
	} catch {
		/* best-effort size — never blocks the stat line */
	}
	const modelNames = names.filter((n) => !n.startsWith(SITE_CACHE_PREFIX));
	const siteCacheNames = names.filter((n) => n.startsWith(SITE_CACHE_PREFIX));
	const [modelBytes, siteCacheBytesTotal] = await Promise.all([cacheBytes(modelNames), cacheBytes(siteCacheNames)]);
	// Crash records ride in the DECKS line rather than earning a category of their
	// own: they live in the same store, under the same `lattice-studio-` prefix,
	// and "Delete Everything" already takes them. A sixth row for a few KB would
	// be noise; being uncounted would not — an unaccounted writer is how storage
	// accumulation hides from the very panel built to show it.
	const crash = crashReportStats();
	const deckWithCrash = { count: deck.count, bytes: deck.bytes + crash.bytes };
	const library = { count: assets.length, bytes: libraryBytes };
	const models = { count: modelNames.length, bytes: modelBytes };
	const siteCache = { count: siteCacheNames.length, bytes: siteCacheBytesTotal };
	return { decks: deckWithCrash, library, models, siteCache, narration, moveBackup, local: localStorageUse(), decksInLocal: (await import('./deck-shelf-io')).legacyDecks().length > 0, totalBytes: deckWithCrash.bytes + library.bytes + models.bytes + siteCache.bytes + narration.bytes + (moveBackup?.bytes ?? 0) };
}

/** "Clear decks": the decks go, and so do the photos kept to a single deck, which would otherwise be
 *  invisible and unreachable but still hold the quota. Photos shared with every deck stay. */
export async function clearDecksAndTheirPhotos(): Promise<void> {
	clearAllDecks();
	// Every deck's undo history goes too, and the store's generation rises, so a flush already on its
	// way (this page's own `pagehide` on the reload) cannot write a cleared history back (Filo §6.4).
	const histories = import('./studio-filo-persist').then((m) => m.filoStore().clear());
	// The checkpoint, chat and undo-history clears run in IndexedDB; let them finish before the caller reloads.
	await checkpointsSettled();
	await deckVaultSettled();
	await chatsSettled();
	await histories;
	try {
		const { deleteDeckScopedMedia } = await import('./media-store');
		await deleteDeckScopedMedia();
	} catch {
		/* the shelf could not be read: the decks are cleared, and the Library row will still list the photos */
	}
	// A clear frees storage, so the deleted decks do not wait out their 7 days in the vault's Trash.
	await (await import('./media-vault')).emptyVaultTrash();
}

export async function clearLibraryAssets(): Promise<void> {
	const mv = await import('./media-vault');
	try {
		const all = await listAssets();
		await Promise.all(all.map((a: { id: string }) => deleteAsset(a.id)));
		// A save that died between its file and its row leaves a file no row names (media-store `saveMedia`). Clearing
		// the Library means every photo, so the media folders are emptied too, not only the files rows name.
		await mv.clearMediaFolders();
		(await import('./library-staged-delete')).clearStagedShelf(); // nothing left for an Undo to bring back
		(await import('./library-drafts')).clearDrafts(); // no record left to hold an unsaved draft
	} finally {
		// A clear frees storage, so what it deleted does not wait out 7 days in the vault's Trash, even when one delete failed.
		await mv.emptyVaultTrash();
	}
}

export async function clearDownloadedModels(): Promise<void> {
	const names = await cacheNames();
	await Promise.all(names.filter((n) => !n.startsWith(SITE_CACHE_PREFIX)).map((n) => caches.delete(n)));
}

/** Drop every synthesized narration clip held on this device. Nothing breaks — the next
 *  present re-synthesizes (and re-bills) what it needs. */
export async function clearNarrationAudio(): Promise<void> {
	await clearClips();
}

export async function clearSiteCache(): Promise<void> {
	const names = await cacheNames();
	await Promise.all(names.filter((n) => n.startsWith(SITE_CACHE_PREFIX)).map((n) => caches.delete(n)));
}

export type ClearEverythingResult = { succeeded: string[]; failed: string[] };

/**
 * Delete everything Privacy & Data manages in one go — decks, Library, the
 * OpenRouter connection, downloaded models, the site cache, narration audio, and
 * ⌘K's saved deck index. Preferences
 * (language, handle style, validation toggles, onboarding flag…) are left as-is.
 *
 * Decks clear synchronously and unconditionally first — that step never fails
 * partway (it's a plain localStorage sweep) — so it's always in `succeeded`.
 * The other four run via `allSettled`, not `all`: a fail-fast `Promise.all`
 * would abort the remaining clears the instant one rejects, while decks were
 * ALREADY irreversibly gone — the caller needs to know exactly what did and
 * didn't clear, not a single all-or-nothing error.
 */
/** Erase the retired Drawing Board's IndexedDB and its orphaned preference keys.
 *  Nothing else in the app can reach either any more — the modules that owned them were
 *  deleted with the route — so without this "Delete everything" silently left a database
 *  and two localStorage keys behind on the user's origin. Best-effort: a blocked delete
 *  (another tab holding the DB open) resolves rather than failing the whole erase. */
export async function clearRetiredDrawingBoardData(): Promise<void> {
	try {
		// The Drawing Board's standing-instructions key. ORPHANED, not live: the Studio keeps
		// its own in `lattice-studio-instructions` (studio-store) and never adopted this one,
		// and its last reader was removed from the spend kernel. Clearing it therefore erases
		// Drawing-Board residue, not a current preference. The key keeps the assistant's old
		// name (now Mastro, #3776) because it must match what is on users' disks to delete it.
		localStorage.removeItem('lattice-db-architect-instructions');
	} catch {
		/* storage unavailable */
	}
	if (typeof indexedDB === 'undefined') return;
	await new Promise<void>((resolve) => {
		let req: IDBOpenDBRequest;
		try {
			req = indexedDB.deleteDatabase(RETIRED_DB);
		} catch {
			resolve();
			return;
		}
		req.onsuccess = () => resolve();
		req.onerror = () => resolve();
		// `blocked` fires when another tab still holds it open; the delete completes when
		// they close, and we must not hang the erase waiting for that.
		req.onblocked = () => resolve();
	});
}

export async function clearEverything(): Promise<ClearEverythingResult> {
	clearAllDecks();
	// The undo histories too (Filo §6.4); their result counts toward "decks" below.
	const historiesCleared = import('./studio-filo-persist').then((m) => m.filoStore().clear());
	await checkpointsSettled();
	await deckVaultSettled();
	await chatsSettled();
	// Crash records carry deck titles, page URLs, the user agent and error stacks
	// — "your data" by any reading, so the sweep has to reach them or the promise
	// in this file's header ("must not leave that behind, or the privacy promise
	// is false") is false. Synchronous and local, so it rides with clearAllDecks
	// rather than joining the async task list below.
	clearAllSessions();
	const tasks: [string, () => Promise<void>][] = [
		['library', clearLibraryAssets],
		['openrouter', disconnectAllProviders],
		['models', clearDownloadedModels],
		['cache', clearSiteCache],
		['narration', clearNarrationAudio],
		// The move's backup holds a copy of every deck and photo: clearing everything has to reach it.
		['backup', () => import('./media-vault-move').then((m) => m.deletePreMoveBackup())],
		['retired', clearRetiredDrawingBoardData],
		// ⌘K's deck index holds every word and title of every deck (lib/deck-search-client.ts).
		['search', () => import('@/lib/deck-search-client').then((m) => m.clearDeckSearchIndex())],
	];
	const results = await Promise.allSettled(tasks.map(([, fn]) => fn()));
	// Then the vault's Trash, as its own step once every clear above has settled: "everything" leaves no week of deleted
	// decks and photos behind, and a failure here is reported, never hidden behind a library error.
	tasks.push(['trash', () => import('./media-vault').then((m) => m.emptyVaultTrash())]);
	results.push(...(await Promise.allSettled([tasks[tasks.length - 1][1]()])));
	// Decks are cleared synchronously except their checkpoints and chats, which live in IndexedDB.
	const decksCleared = (await lastCheckpointClear()) && (await lastChatClear()) && (await historiesCleared);
	const succeeded = decksCleared ? ['decks'] : [];
	const failed: string[] = decksCleared ? [] : ['decks'];
	for (const [i, r] of results.entries()) (r.status === 'fulfilled' ? succeeded : failed).push(tasks[i][0]);
	return { succeeded, failed };
}

/** A short human size for a stat line ("~2.3 MB", "~1.05 GB"); '' when there's
 *  nothing to show. Every Governance size is an estimate (a JSON-stringified
 *  proxy for Library assets, a content-length/blob-size read for caches), so
 *  it's prefixed accordingly — reuses the one byte formatter (reference-doc.ts)
 *  the refdoc cards already use, rather than a second KB/MB/GB ladder. */
export function fmtBytes(bytes: number): string {
	if (!bytes) return '';
	return `~${formatBytes(bytes)}`;
}
