/**
 * Which vault paths sync to Drive (design §6.1, §6.4; vault README). Pure; no imports.
 *
 * Synced: `Decks/`, `Library/`, each deck's doc files under `.feybon/decks/<id>/` (bases and update files), and each
 * Library photo or video's record, `.feybon/media/<id>.json` (its name, scope and details; the Studio's
 * `media-sync.ts` writes and reads them).
 * Also synced, as MERGEABLE files (every device writes the one path, so the engine merges, never overwrites; engine.ts
 * `MergeHooks`): each deck's chat, `.feybon/chats/<id>.yjs` (its Yjs state), and the settings that roam,
 * `.feybon/settings.json` (last writer wins per key). Storage slice 8.
 * Never synced:
 *   · `.feybon/backups/`: the workspace backup holds a copy of every deck and photo (vault README).
 *   · `.feybon/decks/<id>/pending/`: one tab's edits since its last update file, rewritten on every save.
 *   · `.feybon/decks/<id>/head.json`: this device's stamp. Drive gets its own copy as `heads/<device>.json`.
 *   · `.feybon/decks/<id>/answered.json`: the last review of an outside edit answered on this device.
 *   · `Library/Audio/`: in v1 it holds only the narration cache, which every device rebuilds; syncing it would trade
 *     an eviction for a Drive trash on every device.
 */

/** Drive-only: each device's latest deck stamp, which an outside edit's adoption reads (§6.4, Outside edits). */
export const HEADS_RE = /^\.feybon\/decks\/([^/]+)\/heads\/([^/]+)\.json$/;
export const DECK_MD_RE = /^Decks\/([^/]+)\.md$/;
export const DECK_FILE_RE = /^\.feybon\/decks\/([^/]+)\//;
export const PENDING_RE = /^\.feybon\/decks\/([^/]+)\/pending\//;
/** Drive-only: a deck deleted in Feybon. Only this deletes a deck on other devices; a deck.md missing from Drive never does. */
export const TOMB_RE = /^\.feybon\/deleted\/([^/]+)\.json$/;
export const tombPath = (id: string) => `.feybon/deleted/${id}.json`;
/** The open review of an edit made to a deck outside Feybon (`components/studio/outside-review.ts`): synced, so the
 *  device that adopted the edit first is the one that asks, and an answer on it closes the question everywhere. */
export const REVIEW_RE = /^\.feybon\/reviews\/([^/]+)\.json$/;
/** A Library photo or video's record: what another device needs to list it (`components/studio/media-sync.ts`). */
export const MEDIA_RECORD_RE = /^\.feybon\/media\/([A-Za-z0-9_-]{1,64})\.json$/;

/** A deck's chat (§6.1, after #3147): its Yjs document's state, one file per deck, written by every device. */
export const CHAT_RE = /^\.feybon\/chats\/([A-Za-z0-9_-]{1,128})\.yjs$/;
export const chatPath = (id: string) => `.feybon/chats/${id}.yjs`;
/** The settings that roam (§6.1): one small JSON file, last writer wins per key. */
export const SETTINGS_PATH = '.feybon/settings.json';
/** Written by every device at one path: merged on pull, and never overwritten blind on push (engine.ts `MergeHooks`). */
export function mergeable(path: string): boolean {
	return path === SETTINGS_PATH || CHAT_RE.test(path);
}

/** A local write that starts a cycle: one that can go up now. Not deck.md or a pending file, which wait for the update file. */
export function triggers(path: string): boolean {
	return syncs(path) && !DECK_MD_RE.test(path);
}

export function syncs(path: string): boolean {
	if (DECK_MD_RE.test(path)) return true;
	if (path.startsWith('Library/')) return !path.startsWith('Library/Audio/');
	if (MEDIA_RECORD_RE.test(path)) return true;
	if (REVIEW_RE.test(path)) return true;
	if (mergeable(path)) return true;
	const m = /^\.feybon\/decks\/[^/]+\/(.+)$/.exec(path);
	if (!m) return false;
	return /^base-[0-9a-f]+\.yjs$/.test(m[1]) || /^updates\/[^/]+\.yjsu$/.test(m[1]);
}

/** Push and pull order: doc files first, assets, then deck.md last, so a deck.md never arrives ahead of the doc files it was written from. */
export function rank(path: string): number {
	if (TOMB_RE.test(path)) return -1;
	if (path.startsWith('.feybon/')) return 0;
	if (path.startsWith('Library/')) return 1;
	return 2;
}

export const byRank = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);

export const dirOf = (path: string) => {
	const i = path.lastIndexOf('/');
	return i < 0 ? '' : path.slice(0, i);
};
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
