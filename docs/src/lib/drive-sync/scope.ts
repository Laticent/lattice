/**
 * Which vault paths sync to Drive (design §6.1, §6.4; vault README). Pure; no imports.
 *
 * Synced: `Decks/`, `Library/`, each deck's doc files under `.lattice/decks/<id>/` (bases and update files), and each
 * Library photo or video's record, `.lattice/media/<id>.json` (its name, scope and details; the Studio's
 * `media-sync.ts` writes and reads them).
 * Never synced:
 *   · `.lattice/backups/`: the workspace backup holds a copy of every deck and photo (vault README).
 *   · `.lattice/decks/<id>/pending/`: one tab's edits since its last update file, rewritten on every save.
 *   · `.lattice/decks/<id>/head.json`: this device's stamp. Drive gets its own copy as `heads/<device>.json`.
 *   · `Library/Audio/`: in v1 it holds only the narration cache, which every device rebuilds; syncing it would trade
 *     an eviction for a Drive trash on every device.
 */

/** Drive-only: each device's latest deck stamp, which an outside edit's adoption reads (§6.4, Outside edits). */
export const HEADS_RE = /^\.lattice\/decks\/([^/]+)\/heads\/([^/]+)\.json$/;
export const DECK_MD_RE = /^Decks\/([^/]+)\.md$/;
export const DECK_FILE_RE = /^\.lattice\/decks\/([^/]+)\//;
export const PENDING_RE = /^\.lattice\/decks\/([^/]+)\/pending\//;
/** Drive-only: a deck deleted in Lattice. Only this deletes a deck on other devices; a deck.md missing from Drive never does. */
export const TOMB_RE = /^\.lattice\/deleted\/([^/]+)\.json$/;
export const tombPath = (id: string) => `.lattice/deleted/${id}.json`;
/** The open review of an edit made to a deck outside Lattice (`components/studio/outside-review.ts`): synced, so the
 *  device that adopted the edit first is the one that asks, and an answer on it closes the question everywhere. */
export const REVIEW_RE = /^\.lattice\/reviews\/[^/]+\.json$/;
/** A Library photo or video's record: what another device needs to list it (`components/studio/media-sync.ts`). */
export const MEDIA_RECORD_RE = /^\.lattice\/media\/([A-Za-z0-9_-]{1,64})\.json$/;

/** A local write that starts a cycle: one that can go up now. Not deck.md or a pending file, which wait for the update file. */
export function triggers(path: string): boolean {
	return syncs(path) && !DECK_MD_RE.test(path);
}

export function syncs(path: string): boolean {
	if (DECK_MD_RE.test(path)) return true;
	if (path.startsWith('Library/')) return !path.startsWith('Library/Audio/');
	if (MEDIA_RECORD_RE.test(path)) return true;
	if (REVIEW_RE.test(path)) return true;
	const m = /^\.lattice\/decks\/[^/]+\/(.+)$/.exec(path);
	if (!m) return false;
	return /^base-[0-9a-f]+\.yjs$/.test(m[1]) || /^updates\/[^/]+\.yjsu$/.test(m[1]);
}

/** Push and pull order: doc files first, assets, then deck.md last, so a deck.md never arrives ahead of the doc files it was written from. */
export function rank(path: string): number {
	if (TOMB_RE.test(path)) return -1;
	if (path.startsWith('.lattice/')) return 0;
	if (path.startsWith('Library/')) return 1;
	return 2;
}

export const byRank = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);

export const dirOf = (path: string) => {
	const i = path.lastIndexOf('/');
	return i < 0 ? '' : path.slice(0, i);
};
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
