// The deck shelf's vault side (vault slice 3), loaded on first use: the shelf's hydration, each deck's ordered
// write queue, and the move's hand-overs. The synchronous half, and the guard, are in studio-store.ts.
// As built: engineering/decisions/2026-11-28-vault-slice-3-as-built.md.

import { normalizeSourceText } from '@/lib/normalize-source-text';
import type { Change } from '@/lib/vault';
import { shelfOf } from './deck-shelf-bridge';
import type { DeckVault } from './deck-vault';
import { DECKS } from './decks';

/** Tell the open Studio its deck list changed (S6c): a deck sync brought, or `removed`, one another device deleted.
 *  Returns true when the Studio took the removal on itself (it may keep a deck it holds unsaved edits for). */
function listChanged(removed?: string, away = false): boolean {
	return shelfOf().announceDeckList(removed, away);
}

/** A new list entry for a deck the shelf read: a deck whose file came back to the desktop folder takes its old entry
 *  (its history is still there, studio-store `awayDeck`); any other gets one from its text. */
function entryFor(id: string, text: string) {
	return shelfOf().takeAwayDeck(id) ?? { id, title: shelfOf().titleFromSource(text, 'Untitled deck'), builtin: DECKS.some((d) => d.id === id) };
}

let engineP: Promise<DeckVault | null> | null = null;
/** This tab's one deck engine (null with no vault). The move uses it too, so the tab holds one Web Lock slot. */
export function shelfEngine(): Promise<DeckVault | null> {
	engineP ??= (async () => {
		const [{ studioVault }, { DeckVault: Engine }] = await Promise.all([import('./media-vault'), import('./deck-vault')]);
		const vault = await studioVault();
		return vault ? new Engine({ vault }) : null;
	})().catch(() => {
		engineP = null;
		return null;
	});
	return engineP;
}

/** Each deck's vault writes, in order. A save waits for the one before it, so its base is what that one left. */
const chains = new Map<string, Promise<void>>();
/** A deck whose last write failed before its edit reached the doc: that write's base, which the next one diffs from,
 *  so the failed save's edits ride with it instead of reading as already stored. */
const failedBase = new Map<string, string>();
/** Each deck's save that is queued last and has not started: a newer save takes its place (`queueSave`). */
const waiting = new Map<string, { source: string; n: number; done: Promise<boolean> }>();
/** Decks whose last save failed after its edit reached the doc (deck-vault `isHeld`): the doc holds text `vaultText` does
 *  not name, so a save that looks like the vault's text still has to run (it takes that edit back out). */
const held = new Set<string>();
let stopWatch: (() => void) | null = null;
let pagehideOn = false;

function queue(id: string, op: (dv: DeckVault) => Promise<void>): Promise<void> {
	// Anything queued after a waiting save runs after it, so a newer save may no longer take that save's place.
	waiting.delete(id);
	const p = (chains.get(id) ?? Promise.resolve()).then(async () => {
		const dv = await shelfEngine();
		if (!dv) throw new Error('the storage vault did not open');
		await op(dv);
	});
	const settledP = p.catch(() => {});
	chains.set(id, settledP);
	void settledP.then(() => {
		if (chains.get(id) === settledP) chains.delete(id);
	});
	return p;
}
export async function settled(): Promise<void> {
	while (chains.size) await Promise.all([...chains.values()]);
}
export function reset(): void {
	engineP = null;
	chains.clear();
	waiting.clear();
	held.clear();
	failedBase.clear();
	borrowed.clear();
	told.clear();
	landings.clear();
	rereading.clear();
	reads.clear();
	warnedLost.clear();
	noFile.clear();
	lastSeq.clear();
	tabLock = undefined;
	undone.clear();
	stopWatch?.();
	stopWatch = null;
	readAgain = null;
}

/** Saves the vault may not have got, of decks that are no longer the boot deck: `{ [id]: { text, base } }`, the boot
 *  cache's shape. A switch flushes the deck it leaves, and the next deck's boot cache replaced the left deck's while
 *  its write was still in flight, so a reload then lost the edit (studio-watch, followups 4219 p1). The next boot
 *  saves each again from the vault's text, as it does the boot cache's (`hydrate`). */
export const UNSAVED_LS = 'feybon-studio-unsaved';
/** `by`: the Web Lock of the tab that kept it, held for that tab's life. Another tab leaves a copy whose owner still
 *  lives alone, since that tab's own save is still landing, and replaying it there too would add the edit twice. */
type Kept = { text: string; base?: string; by?: string; seq?: number };
/** Each save this tab queues gets the next number, so a landing can tell a save queued before a copy was kept from one after. */
let saveSeq = 0;
const lastSeq = new Map<string, number>();
let tabLock: string | null | undefined;
/** This tab's lock, taken on first use and held until the tab closes; null without Web Locks. */
function heldTabLock(): string | null {
	if (tabLock !== undefined) return tabLock;
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	if (!locks?.request) return (tabLock = null);
	tabLock = `feybon-tab-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
	void locks.request(tabLock, () => new Promise<void>(() => {})).catch(() => {});
	return tabLock;
}
/** How many saves of each deck this tab has landed. */
const landings = new Map<string, number>();
/** What this tab's startup copy of `id` says of it, so a tab that opens on that copy can tell whose text it is, and later
 *  that it landed. */
export function tabMark(id: string): { by?: string; n?: number } {
	const by = heldTabLock();
	return by ? { by, n: landings.get(id) ?? 0 } : {};
}
/** The Web Locks held now by any tab of this browser; empty where the browser cannot say. */
async function heldLocks(): Promise<Set<string>> {
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	if (!locks?.query) return new Set();
	try {
		return new Set(((await locks.query()).held ?? []).map((l) => l.name ?? ''));
	} catch {
		return new Set();
	}
}
function readUnsaved(): Record<string, Kept> {
	const v = shelfOf().read<Record<string, Kept>>(UNSAVED_LS);
	return v && typeof v === 'object' ? v : {};
}
function writeUnsaved(all: Record<string, Kept>): void {
	if (!Object.keys(all).length) shelfOf().remove(UNSAVED_LS);
	else if (shelfOf().writeOrError(UNSAVED_LS, JSON.stringify(all)) !== null) console.warn('feybon: no room to keep an unsaved deck edit across a reload');
}
/** The boot cache moved off `left`: keep its copy while a save of it is still in flight (studio-store `writeBootCache`). */
export function keepIfSaving(left: { id: string; text: string; base?: string }): void {
	// A save that has just landed, its chain not yet cleared: the vault holds the text, so there is nothing to keep.
	if (!chains.has(left.id) || shelfOf().vaultText.get(left.id) === normalizeSourceText(left.text)) return;
	const all = readUnsaved();
	const by = heldTabLock();
	all[left.id] = { text: left.text, ...(left.base ? { base: left.base } : {}), ...(by ? { by } : {}), seq: lastSeq.get(left.id) };
	writeUnsaved(all);
}
/** Kept by this tab (without Web Locks, every copy counts as this tab's). */
function mine(k: Kept): boolean {
	return tabLock !== undefined && k.by === (tabLock ?? undefined);
}
/** This tab wrote the boot cache for `id` with `text` over `base`: it holds the newer text, so this tab's own copy of
 *  `id` takes it. Left as it was, the copy would replay over a line the person deleted after coming back to the deck (the
 *  checker's finding A). Every tab shares the cache, so while a save of `id` is in flight the copy stays, with the
 *  cache's text, in case another tab overwrites the cache before it lands (finding N1); with none in flight it goes. */
export function bootCacheNames(id: string, text: string, base?: string): void {
	const all = readUnsaved();
	const k = all[id];
	if (!k || !mine(k)) return;
	if (chains.has(id)) all[id] = { ...k, text, base, seq: lastSeq.get(id) };
	else delete all[id];
	writeUnsaved(all);
}
/** Save number `n` of `id` with `source` landed as `merged`. A kept copy of that text is in the vault now. So is this
 *  tab's own copy when the save was queued with or after it: its text was typed over the copy, even where the person
 *  deleted the kept lines. A save queued before the copy moves its base on, so a reload that cuts off the copy's own save
 *  still replays it over what landed (the checker's finding B). */
function landedKept(id: string, source: string, merged: string, n: number): void {
	const all = readUnsaved();
	const k = all[id];
	if (!k || (k.text !== source && !mine(k))) return;
	if (k.text === source || k.seq == null || n >= k.seq) delete all[id];
	// Only onto a save that landed as sent: one that merged another tab's edit would have the replay erase it (N3).
	else if (merged === source) all[id] = { ...k, base: shelfOf().fnv(merged) };
	else delete all[id];
	writeUnsaved(all);
}

/** The shelf's record of a save that landed: the vault holds `merged`, built from `source`. */
function landed(id: string, source: string, merged: string): void {
	landings.set(id, (landings.get(id) ?? 0) + 1);
	failedBase.delete(id);
	held.delete(id);
	shelfOf().vaultText.set(id, merged);
	// The vault holds `source` now: a newer unconfirmed save is built on it; with none, the vault's text is the base.
	const entry = shelfOf().shelf.get(id);
	if (entry) {
		if (entry.text === source) delete entry.fromSum;
		else entry.fromSum = shelfOf().fnv(source);
	}
}
/**
 * Save `source` over `base` in the vault, after the saves queued before it. Resolves true when it landed.
 *
 * ONE WAITING SAVE PER DECK. A save is a full round trip of vault writes, seconds long on a loaded device, and the
 * autosave queues one at each pause in typing. Run one by one, every text typed in between was written in full, and the
 * vault, the other tabs and Drive trailed the editor by the whole backlog (35 s for one typed line under load, the
 * index-hash diagnostic on #3581). So a save that has not started yet takes the newer text, when the newer one is built
 * on it (its base is the waiting save's text); the base stays the one the waiting save was queued with. And a save of the
 * text the vault already holds, with nothing in flight and no held failure, writes nothing: another tab's text, heard and
 * echoed back by the editor.
 */
export function queueSave(id: string, base: string, source: string, fromHydrate = false): Promise<boolean> {
	const n = ++saveSeq;
	const first = !lastSeq.has(id);
	lastSeq.set(id, n);
	// The deck's first save here may have written its startup copy before this module could name the tab.
	if (first && !fromHydrate) shelfOf().writeBootCache(id);
	const w = fromHydrate ? undefined : waiting.get(id);
	// Only a save built on the waiting one's text: one with another base (a save from outside the editor, which moves no
	// base) carries edits the newer text lacks, so it queues on its own.
	if (w && base === w.source) {
		w.source = source;
		w.n = n;
		return w.done;
	}
	if (!fromHydrate && !chains.has(id) && !failedBase.has(id) && !held.has(id) && shelfOf().vaultText.get(id) === source) {
		landed(id, source, source);
		landedKept(id, source, source, n);
		if (shelfOf().shelf.has(id)) shelfOf().writeBootCache(id);
		return Promise.resolve(true);
	}
	const mine = { source, n, done: Promise.resolve(true) };
	mine.done = queue(id, async (dv) => {
		if (waiting.get(id) === mine) waiting.delete(id);
		const { source, n } = mine;
		// A save waits for the shelf to read the vault, so a save the last session could not finish (the boot cache's
		// text) is known first and this one diffs from the vault's text (the red team's finding 2).
		if (!fromHydrate) await shelfOf().decksReady().catch(() => {});
		const from = failedBase.get(id) ?? base;
		try {
			const { merged } = await dv.save(id, from, source);
			(globalThis as any).LOG?.push(`  save[${tabLock?.slice(11,14)}] ${fromHydrate} ${JSON.stringify([from, source, merged])}`);
			landed(id, source, merged);
			landedKept(id, source, merged, n);
			if (borrowed.has(id)) borrowed.set(id, source);
			// The cache says so at once, even with a newer save still queued: its base moves with `fromSum`, so a reload
			// that cuts the newer one off replays it onto what landed here.
			if (shelfOf().shelf.has(id)) shelfOf().writeBootCache(id);
			// Not while the other tab's lines are only on their way (`borrowed`): the editor would drop them, then show them again.
			if (merged !== source && !borrowed.has(id) && shelfOf().shelf.get(id)?.text === source) heardDeck(id, merged, source);
		} catch (error) {
			// Failed after the edit reached the doc (deck-vault `isHeld`): the doc holds it, and the next write carries it.
			if ((error as { deckHeld?: boolean } | null)?.deckHeld) {
				held.add(id);
				failedBase.delete(id); // the doc has that edit now: from there, the next save would add it again
			}
			else if (!failedBase.has(id)) failedBase.set(id, from);
			throw error;
		}
	}).then(
		() => true,
		(error) => {
			// A save that never started (the vault did not open) leaves the wait here: a later save must not join a settled one.
			if (waiting.get(id) === mine) waiting.delete(id);
			shelfOf().reportSourceWriteError(id, error);
			return false;
		},
	);
	if (!fromHydrate) waiting.set(id, mine);
	return mine.done;
}
/** `keep`: the text of a deck with no vault file of its own, written first so the remove sends it to the Trash
 *  (studio-store `purgeDeckDelete`). `typed`: the text is the deck's own (its key or shelf), not a canonical stand-in.
 *  A write that fails (a full disk) still lets the delete finish: the deck goes, as it did before it could reach the
 *  Trash, never half-deleted. */
export function removeDeck(id: string, keep?: { text: string; typed: boolean }): void {
	void queue(id, async (dv) => {
		if (keep) {
			try {
				const was = await dv.readDeck(id);
				// No file: the text goes in. A file older than the deck's own text (a boot move's copy whose swap a save
				// refused) takes that text, so the Trash holds what the person last saw. A stand-in never replaces a file.
				if (was === null) await dv.save(id, keep.text, keep.text);
				else if (keep.typed && was !== keep.text) await dv.save(id, was, keep.text);
			} catch (err) {
				console.error('[deck-shelf] a deleted deck could not be kept in the Trash', err);
			}
		}
		await dv.remove(id);
	})
		.catch(() => {})
		.finally(() => {
			if (keep) shelfOf().doneKeeping(id);
		});
}
/** What an Undo of a delete did with the deck's vault files (`deckUndoSettled`). */
export type UndoneFiles = 'kept' | 'restored' | 'lost';
const undone = new Map<string, Promise<UndoneFiles>>();
/** What the last Undo of `id`'s delete did with its vault files: 'restored' when they came back from the Trash, 'lost' when
 *  the Trash no longer held them, 'kept' when nothing had moved them. Read once studio-store has handed the Undo over
 *  (`deckVaultSettled`). */
export function deckUndoSettled(id: string): Promise<UndoneFiles> {
	return undone.get(id) ?? Promise.resolve('kept');
}
/**
 * The vault half of an Undo (studio-store `restoreDeckDelete`). While a deck is staged, sync can remove its files: another
 * device deleted it too, and the pull sends them to the vault's Trash (drive-sync engine.ts). Put back from the shelf
 * alone, the next save would write the deck as new and drop its history. So the files come back from the Trash on the
 * deck's own queue, before any save typed after the Undo. 'lost': the Trash no longer holds them all. The deck is then
 * written from this browser's copy, so it survives a reload and syncs as a new copy, and a notice says so. Version
 * history (checkpoints) is kept apart and never touched. Here, not in the shell, to keep it out of the eager bundle.
 */
export function bringBackDeck(id: string, listed: string): Promise<UndoneFiles> {
	let out: UndoneFiles = 'kept';
	const done = queue(id, async (dv) => {
		if (await dv.readDeck(id).then((t) => t !== null, () => true)) return; // its files are where they were
		try {
			await dv.restore(id);
			out = 'restored';
		} catch (err) {
			// `exists`: a save made the deck again at this id first (it holds the place, as the Deleted tab's restore says).
			if ((err as { code?: string } | null)?.code === 'exists') return;
			// `not-found` (purged from the Trash) or `damaged` (its bytes are gone): history did not all come back.
			out = 'lost';
			// Never half a history: a restore that stopped partway leaves a doc short of a missing update, and the next save
			// would drop that update's lines unsaid (the checker's R1). The doc files that came back go back to the Trash (not
			// listed in Deleted, which lists a deck by its deck.md; purged after 7 days), and the deck is written from the
			// shelf's copy: a new base when deck.md is gone too, otherwise deck.md adopted and the shelf's edits on top. Diffed
			// from what the vault holds, so a line only this browser has is kept (R4). It survives a reload and syncs again as
			// a new copy. deck.md stays live, so no other tab reads the listed deck as deleted (R3).
			await dv.dropHistory(id);
			const text = shelfOf().shelf.get(id)?.text;
			if (text) landed(id, text, (await dv.save(id, (await dv.readDeck(id)) ?? text, text)).merged);
		}
	})
		.then(
			() => out,
			() => out,
		)
		.then(async (files) => {
			// Loaded only now: the notice module draws with sonner, which no other caller of this module needs.
			if (files === 'lost') {
				const text = shelfOf().shelf.get(id)?.text;
				const name = text ? shelfOf().titleFromSource(text, listed) : listed;
				// Destructured in the callback, so the bundler keeps only `notify` (a namespace read keeps every export: +207 B).
				await import('@/lib/notify')
					.then(({ notify }) =>
						notify(`“${name}” is back as a new copy.`),
					)
					.catch(() => {});
			}
			return files;
		});
	undone.set(id, done);
	return done;
}
export function clearDecks(ids: string[]): void {
	for (const id of ids) removeDeck(id);
	// Files of decks no index names (an earlier delete that did not finish).
	void queue('*', async (dv) => {
		for (const e of await dv.vault.list('Decks').catch(() => [])) await dv.vault.remove(e.path).catch(() => {});
		for (const e of await dv.vault.list('.feybon/decks', { recursive: true }).catch(() => [])) await dv.vault.remove(e.path).catch(() => {});
		for (const e of await dv.vault.list('.feybon/reviews').catch(() => [])) await dv.vault.remove(e.path).catch(() => {});
	}).catch(() => {});
}

/** The vault is read: the boot slots take the decks they hold from it, the deck last used and this tab's own. */
function rewriteBootSlots(): void {
	const active = shelfOf().loadActiveDeck()?.deckId;
	if (active) shelfOf().writeBootCache(active);
	const open = shelfOf().openDeckId();
	if (open && open !== active) shelfOf().writeBootCache(open);
}
/** A new text for `id` from the vault: another tab's save, or a merge of this tab's save with one. */
function heardDeck(id: string, text: string, from?: string): void {
	shelfOf().vaultText.set(id, text);
	const e = shelfOf().shelf.get(id);
	(globalThis as any).LOG?.push(`  HEARD[${tabLock?.slice(11,14)}] ${JSON.stringify([text, e])}`);
	if (e?.text === text) {
		// The vault holds what the shelf holds, and no save of it is in flight: nothing is unconfirmed, so no base is
		// kept (one restored from a cache written before its save landed would hold back the next cut-off save).
		if (!chains.has(id)) delete e.fromSum;
		return;
	}
	// No entry: a deck this tab opened before anything saved it, so its editor shows the text it opened (#4603). With
	// neither, this tab never showed the deck's own text (a stand-in, or a deck not open), and the new text is the base.
	const base = from ?? e?.base ?? shelfOf().openedText.get(id) ?? text;
	shelfOf().openedText.delete(id); // the shelf entry set below names the base from here on
	// THIS tab's open deck, never the shared "last used" key: another tab's switch must not make this tab's deck look closed.
	const active = shelfOf().openDeckId() === id;
	shelfOf().shelf.set(id, { text, base: active ? base : text });
	shelfOf().recordListTitles({ [id]: shelfOf().heardEntry(id, JSON.stringify(text).length, text) });
	shelfOf().announceDeckList();
	if (active) {
		shelfOf().writeBootCache(id);
		for (const fn of shelfOf().mergedListeners) fn({ deckId: id, from: base, text });
	}
}

declare const __FEYBON_E2E_HOOKS__: boolean | undefined;
/** True only in the e2e build (astro.config.mjs `define`); `false` in production, so the hook below does nothing there and the minifier drops its body. */
const E2E_HOOKS = typeof __FEYBON_E2E_HOOKS__ !== 'undefined' && __FEYBON_E2E_HOOKS__;
/**
 * TEST-ONLY (e2e builds): while a page sets `window.__feybonShelfHold`, the shelf's read stops after the vault is read and
 * before any deck reaches the shelf (`__feybonShelfHeld` says so), and `window.__feybonShelfRelease()` lets it finish.
 * Everything after the hold runs at once, so `decksReady()` settles in the task that releases it: the order
 * undo-switch-race.spec.ts forces (an Undo whose deck switch has not rendered yet, then the shelf's read settling),
 * which a loaded machine only sometimes gives.
 */
function shelfHold(): Promise<void> | undefined {
	if (!E2E_HOOKS) return undefined;
	const w = window as unknown as { __feybonShelfHold?: boolean; __feybonShelfHeld?: boolean; __feybonShelfRelease?: () => void };
	if (!w.__feybonShelfHold) return undefined;
	return new Promise<void>((resolve) => {
		w.__feybonShelfRelease = () => {
			w.__feybonShelfHold = false;
			resolve();
		};
		w.__feybonShelfHeld = true;
	});
}
/**
 * TEST-ONLY (e2e builds): `window.__feybonDropFromShelf(id)` takes a deck's text off this tab's built shelf, as the
 * still-unexplained drop behind studio-deleted:361 did, so a test can show the list reading it again (`readLostDecks`).
 */
/**
 * TEST-ONLY (e2e builds): when a page sets `window.__studioReadGate`, the watch's read of a deck waits on it after the read
 * returns (with the text it read) and before it is handled, so a test picks the order two reads land in (typed-text-invariant.spec.ts, the two
 * saves read out of order). Production never calls it: the minifier drops the body.
 */
function readGate(id: string, text: string | null): Promise<void> | undefined {
	if (!E2E_HOOKS) return undefined;
	const gate = (window as unknown as { __studioReadGate?: (id: string, text: string | null) => Promise<void> | undefined }).__studioReadGate;
	return gate?.(id, text);
}
function exposeShelfDrop(): void {
	if (!E2E_HOOKS) return;
	(window as unknown as { __feybonDropFromShelf?: (id: string) => void }).__feybonDropFromShelf = (id) => {
		shelfOf().noteShelfDrop(id, 'e2e hook');
		shelfOf().shelf.delete(id);
	};
}
/**
 * Read every vault deck onto the shelf, and rebuild the caches from the vault (design §8): the index's `vault` marks,
 * an index entry for a deck only the vault knows, and the boot cache. A deck still in its localStorage key stays
 * there until the move takes it.
 */
/** Each deck's vault reads this tab started (a watch's or a lost deck's): the numbers still out, the newest that landed,
 *  and the newest that returned text but was dropped for a newer read. Only the newest read still out may land. Before
 *  this, an older read that landed first put its text on the shelf, and the newer read's check that the shelf was as it
 *  found it dropped the newer text, so the tab kept a copy cut off mid-typing (typed-text-invariant:216, run 51852033083). */
const reads = new Map<string, { out: Set<number>; done: number; dropped: number }>();
let readNo = 0;
/** The watch's read, started again: what a failed read calls when it leaves a dropped text as the newest this tab saw. */
let readAgain: ((id: string) => void) | null = null;
function startRead(id: string): number {
	readNo++;
	let e = reads.get(id);
	if (!e) reads.set(id, (e = { out: new Set(), done: 0, dropped: 0 }));
	e.out.add(readNo);
	return readNo;
}
/** Read `n` of `id` returned (`ok`) or failed. True when it may land: it is newer than any read that landed, and no
 *  newer read is still out. A read that fails or finds nothing gives up its place: the newest read still out lands
 *  instead. When none is out and a read that returned text was dropped for this one, the deck is read again, so it is
 *  never left on an older text until the next change. */
function settleRead(id: string, n: number, ok: boolean): boolean {
	const e = reads.get(id);
	if (!e?.out.has(n)) return false;
	const newest = n > e.done && n === Math.max(...e.out);
	e.out.delete(n);
	if (ok && newest) {
		e.done = n;
		return true;
	}
	if (ok) e.dropped = Math.max(e.dropped, n);
	else if (e.dropped > e.done && ![...e.out].some((m) => m > e.dropped)) {
		e.dropped = 0;
		readAgain?.(id);
	}
	return false;
}
/** Deleted on another device (sync's tombstone) or in another tab, while this shelf listed it: off the list here too, with
 *  no reload. Not a deck the move-back took to its key (it has a legacy source by then). The open Studio decides (it keeps
 *  a deck it holds unsaved edits for); with none listening, it goes here. A deck file that left the desktop folder keeps
 *  its history until it comes back or a week passes (`awayDeck`). */
function heardRemoved(id: string, outside: boolean): void {
	if (!shelfOf().isVaultDeck(id) || shelfOf().hasLegacySource(id) || !shelfOf().loadIndex().some((x) => x.id === id)) return;
	if (listChanged(id, outside)) return;
	if (outside) shelfOf().awayDeck(id);
	else shelfOf().deleteDeck(id, { files: false });
}
/** A deck whose vault files are moving under this tab's own work (a write or delete on its queue), or under another tab's
 *  send to the Trash (studio-store `markKeeping`: a built-in's text lives in the vault for a moment on its way there). A
 *  vault read leaves it alone: what it holds now is not what it will hold. */
function inFlight(id: string): boolean {
	return chains.has(id) || shelfOf().isKeeping(id);
}

/** Decks this tab opened on another live tab's unsaved text (#4618), until that tab saves it: the text last saved
 *  here, which shows the other tab's lines though the vault may lack them. */
const borrowed = new Map<string, string>();
/** How long the other tab has. Past this it counts as frozen, and its lines are saved from here. */
const OTHER_TAB_MS = 30_000;
type BootCopy = { id?: string; text?: string; base?: string; by?: string; n?: number };
/** What each other tab last wrote in the shared startup copy: once its save lands, `n` goes up. Heard only
 *  while the shelf is read or a deck is borrowed, since each one is a whole deck to parse. */
const told = new Map<string, BootCopy>();
let onTold: (() => void) | null = null;
function hearCopies(e: StorageEvent): void {
	if (e.key !== shelfOf().BOOT_SRC_LS || !e.newValue) return;
	const copy = JSON.parse(e.newValue) as BootCopy;
	if (copy.by) told.set(copy.by, copy);
	onTold?.();
}
function stopHearing(): void {
	if (borrowed.size || typeof removeEventListener !== 'function') return;
	removeEventListener('storage', hearCopies);
	told.clear();
}
/** Wait until the tab `by` has saved its edit of `id` (`from` to `theirs`), has closed, or has had its time. What is typed
 *  here is saved meanwhile, without that tab's lines. When it did not save them, save them from here. */
async function awaitOther(dv: DeckVault, id: string, { by = '', n }: BootCopy, from: string, theirs: string): Promise<void> {
	const { threeWayText } = await import('@/lib/vault/deck-doc');
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(), OTHER_TAB_MS);
	const landedThere = () => {
		const copy = told.get(by);
		return copy?.id === id && copy.n !== n;
	};
	onTold = () => landedThere() && stop.abort();
	onTold();
	await navigator.locks.request(by, { signal: stop.signal }, () => {}).catch(() => {});
	clearTimeout(timer);
	await queue(id, async () => {
		const mine = borrowed.get(id);
		borrowed.delete(id);
		const cur = await dv.fullText(id);
		if (cur === null) return heardRemoved(id, false);
		if (mine === undefined || !shelfOf().shelf.has(id)) return;
		// The text here with the other tab's edit taken out, so this save adds it. Or, when it landed, put back as it landed,
		// so this save is only what was typed here over that tab's own lines.
		const without = threeWayText(theirs, from, mine);
		const landed = threeWayText(from, theirs, without);
		// That tab may have opened another deck since, and its copy says nothing of this one: then its lines do.
		const lines = (t: string) => t.split('\n');
		const known = new Set([...lines(from), ...lines(without)]);
		const there = landedThere() || lines(theirs).some((l) => !known.has(l) && lines(cur).includes(l));
		const sameLines = lines(landed).sort().join('\n') === lines(mine).sort().join('\n');
		const base = !there ? without : sameLines ? mine : landed;
		const text = (await dv.save(id, base, mine)).merged;
		(globalThis as any).LOG?.push(`  FINAL[${tabLock?.slice(11,14)}] ${landedThere()} ${there} ${JSON.stringify([from, theirs, base, mine, cur, text])}`);
		// Read now: a line typed while that save ran has made a new entry.
		const e = shelfOf().shelf.get(id);
		if (!e) return;
		shelfOf().vaultText.set(id, text);
		// Typed since: that save is queued behind this one, and shows what it merges.
		if (e.text !== mine && e.text !== text) e.fromSum = shelfOf().fnv(mine);
		else delete e.fromSum;
		if (e.text === mine && mine !== text) heardDeck(id, text, mine);
		else shelfOf().writeBootCache(id);
	});
}
/** The boot deck's last save never reached the vault (a reload cut it off, or the tab it came from is still saving it):
 *  save it again from the vault's text, and make any save typed since diff from there too, so the cut-off lines are not
 *  read as deleted. */
function replayCutOff(dv: DeckVault, id: string, text: string, mine: string, live: Set<string>): void {
	shelfOf().vaultText.set(id, text);
	const from = shelfOf().seededFrom.get(id);
	const theirs = normalizeSourceText(from?.text ?? text);
	// Another live tab's own unsaved text (#4618): it is saved there, so here only what was typed over it is.
	const other = from?.by && from.by !== tabLock && live.has(from.by) && from.base === shelfOf().fnv(text) && theirs !== text ? from : undefined;
	if (other) {
		if (borrowed.has(id)) return;
		borrowed.set(id, theirs);
		void awaitOther(dv, id, other, text, theirs).catch((error) => shelfOf().reportSourceWriteError(id, error)).finally(stopHearing);
		return;
	}
	failedBase.set(id, text);
	// A save of it queued here already carries this text: a second one would add it again (#4618).
	if (!chains.has(id)) void queueSave(id, text, mine, true);
}
export async function hydrate(): Promise<void> {
	noFile.clear(); // the shelf is read again: so may every lost deck be
	shelfOf().seedBoot(); // the boot cache is on the shelf first, so a cut-off save in it can be told apart below
	const dv = await shelfEngine();
	shelfOf().setVault(dv ? 'yes' : 'no');
	if (!dv) return;
	// Watch BEFORE the read: another tab's save that lands between the read and a watch started after it would be
	// lost for good, since this tab already holds the older text and nothing reads it again (the two-tab e2e under
	// load, #33). What the watch hears while the read runs waits in `heardEarly` and is read once the shelf is built.
	const heardEarly = new Set<string>();
	if (typeof addEventListener === 'function') addEventListener('storage', hearCopies);
	let live = false;
	const onChange = (id: string, op: Change['op'] = 'write', outside = false) => {
		noFile.delete(id); // its file changed: a lost deck may be read again
		if (borrowed.has(id) && op !== 'remove') return; // read once the other tab's save is settled (`awaitOther`)
		if (inFlight(id)) return; // this tab's own save is in flight (its result carries the merge), or the deck is on its way to the Trash
		// The shelf as the read starts: an edit typed while the read was out (a save not queued yet, or a newer read's
		// result) makes this result stale, and applying it would roll the editor back (the checker's finding 1).
		const seen = shelfOf().shelf.get(id)?.text;
		// Listed when the change ARRIVED, not when its read returns: a deck staged for delete is not listed, and an Undo
		// that lists it again before the read settles must not let a sync removal delete it, Version history and all.
		const listed = shelfOf().loadIndex().some((x) => x.id === id);
		const n = startRead(id);
		const land = (t: string | null) => {
			// A newer read of this deck is out, or returned already: it lands instead, whichever order they finish in.
			if (!settleRead(id, n, true) || chains.has(id) || shelfOf().shelf.get(id)?.text !== seen) return;
			if (t !== null && shelfOf().isVaultDeck(id) && !shelfOf().hasLegacySource(id)) heardDeck(id, t);
			// Deleted on another device or in another tab, while this shelf listed it.
			else if (t === null && op === 'remove' && listed) heardRemoved(id, outside);
			// A deck this shelf has never listed: sync brought it from another device (slice 6). Read the shelf again,
			// which gives it an index entry.
			else if (t !== null && !shelfOf().hasLegacySource(id) && !shelfOf().loadIndex().some((x) => x.id === id)) rehydrateSoon();
		};
		void dv
			.readDeck(id)
			.then((t) => {
				const gate = readGate(id, t);
				if (gate) return gate.then(() => land(t));
				land(t);
			})
			.catch(() => settleRead(id, n, false));
	};
	stopWatch?.();
	// This call's own stop, so a failed read below never stops a newer hydrate's watch (the checker's finding 2).
	const stop = dv.watch((id, c) => {
		if (live) onChange(id, c.op, c.outside === true);
		else heardEarly.add(id);
	});
	stopWatch = stop;
	readAgain = (id) => onChange(id);
	let read: Awaited<ReturnType<typeof dv.readAll>>;
	try {
		read = await dv.readAll();
	} catch (err) {
		// No shelf was built, so nothing will drain `heardEarly`: stop the watch rather than leave it buffering.
		stop();
		if (stopWatch === stop) stopWatch = null;
		throw err;
	}
	const { texts, unreadable } = read;
	const index = shelfOf().loadIndex();
	const staged = shelfOf().stagedIds();
	let changed = false;
	for (const [id, text] of texts) {
		if (shelfOf().hasLegacySource(id)) continue;
		let e = index.find((x) => x.id === id);
		if (!e && leavingList(id, staged)) continue;
		if (!e) {
			e = entryFor(id, text);
			index.push(e);
			changed = true;
		}
		if (!e.vault) {
			e.vault = true;
			changed = true;
		}
	}
	// A mark with no file: the deck was deleted in another tab, or never written. An unreadable file keeps its mark.
	for (const e of index) {
		// Not one saved while the vault was being read (it has a shelf entry or a write in flight): its file is coming.
		if (e.vault && !texts.has(e.id) && !unreadable.includes(e.id) && !shelfOf().unmarked.has(e.id) && !shelfOf().shelf.has(e.id) && !chains.has(e.id)) {
			delete e.vault;
			changed = true;
			shelfOf().openedUnsaved(e);
		}
	}
	if (changed) {
		shelfOf().saveIndex(index);
		listChanged(); // a deck sync brought shows in the open Studio's list now (S6c)
	}
	// The boot slots as this page found them: this tab's own first, so a reload onto a deck that is not the last used
	// still replays its cut-off save (studio-store TAB_BOOT_SRC_SS).
	const caches = [shelfOf().readTabSlot(), shelfOf().read<{ id?: string; base?: string }>(shelfOf().BOOT_SRC_LS)];
	// Saves of decks the person had switched away from, cut off by a reload before they landed (UNSAVED_LS).
	// Only copies whose tab is gone: a live tab's own save is still landing (`Kept.by`).
	const held = await heldLocks();
	await shelfHold();
	const unsaved = Object.fromEntries(Object.entries(readUnsaved()).filter(([, k]) => !k.by || !held.has(k.by)));
	for (const [id, text] of texts) {
		if (shelfOf().hasLegacySource(id)) continue;
		const mine = shelfOf().shelf.get(id)?.text;
		const cache = caches.find((c) => c?.id === id);
		if (cache && mine != null && mine !== text && cache.base === shelfOf().fnv(text)) {
			replayCutOff(dv, id, text, mine, held);
			continue;
		}
		// A save in flight read the vault before it landed: its result carries the merge, so the editor is not rolled
		// back to the text read here (the red team's finding 3). Or a kept copy of a deck switched away from is saved again.
		if (savingOrReplayed(id, text, unsaved[id])) continue;
		heardDeck(id, text);
	}
	dropStaleKept(Object.keys(unsaved).filter((id) => !unreadable.includes(id)));
	stopHearing();
	rewriteBootSlots();
	exposeShelfDrop();
	live = true;
	for (const id of heardEarly) onChange(id);
	if (!pagehideOn && typeof addEventListener === 'function') {
		pagehideOn = true;
		// With Drive on, this tab tells the tab that syncs when it is visible and used (drive-presence.ts, S6c).
		try {
			if (localStorage.getItem('feybon:drive') === 'on') void import('./drive-presence').then((m) => m.wirePresence());
		} catch {
			// No storage: no Drive either.
		}
		wireShelfVisibility();
	}
}

/** The shelf's part in the page's visibility (#4314): the device id, slot and leftovers taken now, while the page is
 *  visible, not by a save as it hides; and promotion on the page's return. */
function wireShelfVisibility(): void {
	if (typeof document === 'undefined') return;
	if (document.visibilityState !== 'hidden') void shelfEngine().then((e) => e?.warm()).catch(() => {});
	promoteOnReturn(document, () => void shelfEngine().then((e) => e?.promoteAll()).catch(() => {}));
}

/**
 * Promote this tab's pending edits (they become update files, which Drive sync sends) when the page is SHOWN again, never
 * as it hides (#4314). A promotion takes the vault's next sequence number, a readwrite transaction on the vault index's
 * `meta` store. On iOS a page frozen or torn down right after hiding never finished that transaction, and the next Studio
 * page's vault open, whose first read is of `meta`, waited on it for good (the iPhone present-memory probe, arm 1;
 * reproduced in Linux WebKit by a second connection holding a readwrite on `meta`). A tab that closes and never comes
 * back leaves its edits in its pending files, already in the vault, which every tab reads: the tab that syncs adopts
 * them on its next cycle once a minute has passed (deck-vault `promoteDue`; up to 5 minutes when idle, only while a tab
 * is visible), or the next Studio page does, on its first save or deck open (`me`). The owner's pick, "A′+4" (command
 * center event 260d038e-c9df-4e9d-9609-81b2288d53e9, 2026-12-18), which changes #4203's "sent on leave".
 * Returns the call that stops listening.
 */
export function promoteOnReturn(doc: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>, promote: () => void): () => void {
	const onVisibility = () => {
		if (doc.visibilityState === 'visible') promote();
	};
	doc.addEventListener('visibilitychange', onVisibility);
	return () => doc.removeEventListener('visibilitychange', onVisibility);
}

/**
 * A kept copy of a deck the person had switched away from (`UNSAVED_LS`), whose save a reload cut off: when the vault
 * still holds the text that save started from, it never landed, so it is saved again, the same way as the boot cache's,
 * and the copy is kept until it lands. True when it was, or when a save of `id` is already in flight.
 */
function savingOrReplayed(id: string, text: string, kept: { text: string; base?: string } | undefined): boolean {
	if (chains.has(id)) return true;
	if (!kept || kept.text === text || kept.base !== shelfOf().fnv(text)) return false;
	const t = normalizeSourceText(kept.text);
	shelfOf().shelf.set(id, { text: t, base: t });
	shelfOf().vaultText.set(id, text);
	failedBase.set(id, text);
	void queueSave(id, text, t, true);
	// This tab owns the copy now, so its later saves clear it (the checker's finding C).
	const all = readUnsaved();
	const by = heldTabLock();
	if (all[id]) all[id] = { ...all[id], ...(by ? { by } : {}), seq: lastSeq.get(id) };
	writeUnsaved(all);
	return true;
}

/** A kept copy the vault moved past (another tab saved since, or the save had landed after all), or of a deck gone, is
 *  dropped (not one whose deck could not be read this boot): the vault's text stands, as it does for the boot cache. One still saving stays until it lands. */
function dropStaleKept(ids: string[]): void {
	const stale = ids.filter((id) => !chains.has(id));
	if (!stale.length) return;
	const all = readUnsaved();
	for (const id of stale) delete all[id];
	writeUnsaved(all);
}

/**
 * A deck off the index that a vault read must not list again: moving under this tab's work or on its way to the
 * Trash (`inFlight`: deleted in this tab while the vault was being read, or a built-in's text kept for a moment), or
 * deleted with Undo still open (`staged`: its files stay until the window ends, and listing it again would undo the
 * delete, or the Undo of a restore, on its own). A restore from the Deleted tab is heard as sync, so a read it starts
 * can land after that Undo (studio-deleted.spec.ts). Undo lists the deck again; the purge deletes its files.
 */
function leavingList(id: string, staged: Set<string>): boolean {
	return inFlight(id) || staged.has(id);
}

const rereading = new Set<string>();
const warnedLost = new Set<string>();
/** Lost decks whose read found no file (or failed): not read again until the watch hears of them or the shelf is read
 *  again, so a file that stays unreadable costs one read, not one per list load (the checker's finding 1). */
const noFile = new Set<string>();
/** Read again listed vault decks this built shelf lost (studio-store `loadDeckList`). The read's text lands as another
 *  tab's save does (`heardDeck`), which rewrites the deck's list record and tells the open Studio. One read per deck at a
 *  time. A deck's own save still queued lands before the read; a deck with no file is left to the watch. */
export async function readLostDecks(ids: string[]): Promise<void> {
	const dv = await shelfEngine();
	if (!dv) return;
	await Promise.all(
		ids
			.filter((id) => !rereading.has(id) && !noFile.has(id))
			.map(async (id) => {
				rereading.add(id);
				try {
					// A save of it still on its queue (switching away flushes one) lands first, then the read sees it. Nothing asks
					// again later, so skipping it here left the older name for good (the e2e on Chromium and Firefox).
					for (let c = chains.get(id); c; c = chains.get(id)) await c.catch(() => {});
					if (shelfOf().isKeeping(id)) return; // on its way to the Trash: not this read's
					const n = startRead(id);
					const t = await dv.readDeck(id).catch(() => null);
					// Null here is a failed read: the deck is listed, so its file should be there. (The watch's null is a delete, and lands.)
					if (t === null) noFile.add(id);
					if (settleRead(id, n, t !== null) && t !== null && !inFlight(id) && !shelfOf().shelf.has(id) && shelfOf().isVaultDeck(id) && !shelfOf().hasLegacySource(id)) {
						// Healed, but what took the text off a built shelf is not known yet: say so once per deck, with the last drop. A
						// deck with no drop recorded is one a sync's hydrate is still landing (the checker's finding 2), not a loss.
						const drop = shelfOf().lastShelfDrop(id);
						if (drop && !warnedLost.has(id)) {
							warnedLost.add(id);
							console.warn(`feybon: listed vault deck ${id} was missing from the shelf; read again (last drop: ${drop})`);
						}
						heardDeck(id, t);
					}
				} finally {
					rereading.delete(id);
				}
			}),
	);
}

let rehydrating = false;
/** One hydrate for a burst of new decks (a first sync can bring many). */
function rehydrateSoon(): void {
	if (rehydrating) return;
	rehydrating = true;
	void Promise.resolve()
		.then(() => hydrate())
		.catch(() => {})
		.finally(() => {
			rehydrating = false;
		});
}

// For the move (deck-vault-move.ts).
/** The index's decks whose text is still in its `SRC_PREFIX` key, with that key's raw value. */
export function legacyDecks(): { id: string; raw: string }[] {
	const out: { id: string; raw: string }[] = [];
	for (const e of shelfOf().loadIndex()) {
		try {
			const raw = localStorage.getItem(shelfOf().SRC_PREFIX + e.id);
			if (raw !== null) out.push({ id: e.id, raw });
		} catch {
			/* unavailable */
		}
	}
	return out;
}
/** The raw text in `id`'s localStorage key now, as `legacyDecks` reads it: null when the key is gone, or when the deck is
 *  off the list (deleted, or staged for delete with its key kept for Undo), so the move leaves it alone. */
export function legacyRaw(id: string): string | null {
	if (!shelfOf().loadIndex().some((e) => e.id === id)) return null;
	try {
		return localStorage.getItem(shelfOf().SRC_PREFIX + id);
	} catch {
		return null;
	}
}
/** The vault has `text` for `id`, read back and checked. If the key still holds `raw` (nothing saved meanwhile), the
 *  deck becomes a vault deck and its key goes. Synchronous, so no save can land between the check and the swap. */
export function takeDeckIntoVault(id: string, raw: string, text: string): boolean {
	// A deck that left the list meanwhile (staged for delete, its key kept for Undo) stays as it is: its stage says it has no
	// vault file, and a later purge in another tab, or after a reload, must find the deck where the stage says it is.
	if (!shelfOf().loadIndex().some((e) => e.id === id)) return false;
	try {
		if (localStorage.getItem(shelfOf().SRC_PREFIX + id) !== raw) return false;
	} catch {
		return false;
	}
	shelfOf().shelf.set(id, { text, base: text });
	shelfOf().vaultText.set(id, text);
	shelfOf().markVault(id, true);
	shelfOf().recordListTitles({ [id]: shelfOf().heardEntry(id, JSON.stringify(text).length, text) });
	shelfOf().remove(shelfOf().SRC_PREFIX + id);
	shelfOf().writeBootCache(id);
	return true;
}
/** Vault decks with their shelf text (the move-back reads these). */
export function vaultDecks(): { id: string; text: string | null }[] {
	return [...shelfOf().vaultIds()].map((id) => ({ id, text: shelfOf().shelf.get(id)?.text ?? null }));
}
/** Put `text` back in `id`'s key; true when it is there, read back. The vault's files go after (the caller). */
export function returnDeckToLocal(id: string, text: string): boolean {
	if (shelfOf().writeOrError(shelfOf().SRC_PREFIX + id, JSON.stringify(text)) !== null) return false;
	if (shelfOf().read<string>(shelfOf().SRC_PREFIX + id) !== text) return false;
	shelfOf().markVault(id, false);
	shelfOf().noteShelfDrop(id, 'returned to localStorage');
	shelfOf().shelf.delete(id);
	shelfOf().vaultText.delete(id);
	shelfOf().dropBootSlots(id);
	return true;
}
