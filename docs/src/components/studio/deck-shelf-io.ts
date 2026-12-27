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

/** The boot cache's limit (studio-store `BOOT_CACHE_MAX`): a longer deck waits for the vault, here too. */
const BOOT_CACHE_MAX = 512 * 1024;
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
	rereading.clear();
	reads.clear();
	warnedLost.clear();
	noFile.clear();
	lastSeq.clear();
	tabLock = undefined;
	stopHearing?.();
	stopHearing = null;
	leftOf = null;
	awaited.clear();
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

/**
 * WHAT A CLOSING TAB LEAVES (#4617). A tab that closes right after a keystroke cannot finish its save, and the boot cache
 * holding its text is shared: a tab already open never reads it, and its next save overwrites it. So a tab that hides or
 * closes with a save in flight leaves the text under its own key, `LEFT_PREFIX` (studio-store) + its Web Lock's name. The
 * browser frees that lock when the tab is gone, and only then does another tab, or the next one opened, take the record
 * (`takeLeft`).
 * `base`: the hash of the text the first unconfirmed save was built on, as the boot cache's.
 */
type Left = { id: string; text: string; base?: string; at: number };
/** Records at most, and how long one nothing could use is kept: the vault Trash's 7 days. */
const LEFT_MAX = 16;
const LEFT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
export const LEFT_LABEL = 'Text from a closed tab';
/** The deck this tab's own record is of, while it has one. */
let leftOf: string | null = null;
let stopHearing: (() => void) | null = null;
const leftKeys = (): string[] => {
	try {
		return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((k) => k.startsWith(shelfOf().LEFT_PREFIX));
	} catch {
		return [];
	}
};
/** Called as the page hides or closes (studio-store `onLeave`), and as a save made after that reaches the shelf, in the same
 *  task: a closing page may run no other. Only localStorage: a hiding page starts no IndexedDB write of its own (#4314). */
export function leaveText(id: string | undefined): void {
	if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return;
	const e = id === undefined ? undefined : shelfOf().shelf.get(id);
	// In flight: queued, or handed over and not queued yet (its base is still unconfirmed).
	if (!id || !e || (!chains.has(id) && e.fromSum == null)) return;
	const by = heldTabLock();
	if (!by) return;
	const key = shelfOf().LEFT_PREFIX + by;
	if (e.text.length > BOOT_CACHE_MAX || leftKeys().filter((k) => k !== key).length >= LEFT_MAX) return;
	const left: Left = { id, text: e.text, ...(e.fromSum != null ? { base: e.fromSum } : {}), at: Date.now() };
	if (shelfOf().writeOrError(key, JSON.stringify(left)) === null) leftOf = id;
}
/** A save of `id` landed and this page lives on: its record goes, or names what landed while a newer save is still out. */
function leftLanded(id: string, n: number): void {
	if (leftOf !== id) return;
	shelfOf().remove(shelfOf().LEFT_PREFIX + tabLock);
	leftOf = null;
	if (lastSeq.get(id) !== n) leaveText(id);
}
/** Hear what other tabs leave. This tab's own lock is taken here, long before it may have to leave something. */
function hearLeft(): void {
	if (stopHearing || typeof document === 'undefined' || !heldTabLock()) return;
	const heard = (e: StorageEvent) => {
		if (e.key?.startsWith(shelfOf().LEFT_PREFIX) && e.newValue) takeWhenGone(e.key);
	};
	addEventListener('storage', heard);
	stopHearing = () => removeEventListener('storage', heard);
}
const awaited = new Set<string>();
/** Take the record at `key` once the tab that left it is gone. */
function takeWhenGone(key: string): void {
	const by = key.slice(shelfOf().LEFT_PREFIX.length);
	if (awaited.has(key) || by === tabLock) return;
	awaited.add(key);
	void navigator.locks
		.request(by, () => {})
		.then(() => {
			awaited.delete(key);
			const id = shelfOf().read<Left>(key)?.id;
			if (!id) return;
			// On the deck's own queue, so it is in order with this tab's saves. A save queued behind it carries the merge
			// to the editor, as for any other tab's change (`onChange`).
			let own: Promise<void> | undefined;
			const done = queue(id, (dv) => takeLeft(dv, key, () => chains.get(id) === own));
			own = chains.get(id);
			return done;
		})
		.catch((err) => console.warn('feybon: the text a closed tab left could not be saved yet', err));
}
/** Every record there is now, each once its tab is gone. */
function takeAllLeft(): void {
	if (tabLock) for (const key of leftKeys()) takeWhenGone(key);
}
/** As a page starts, before it reads the decks: what tabs already gone left, so the read finds it in the vault. */
async function takeFree(dv: DeckVault): Promise<void> {
	if (!tabLock) return;
	for (const key of leftKeys())
		await navigator.locks
			.request(key.slice(shelfOf().LEFT_PREFIX.length), { ifAvailable: true }, (free) => (free ? takeLeft(dv, key, () => false) : undefined))
			.catch((err) => console.warn('feybon: the text a closed tab left could not be saved yet', err));
}
/** Save the text a closed tab left, in one tab at a time, so once. A record nothing could use yet waits, up to `LEFT_KEEP_MS`. */
function takeLeft(dv: DeckVault, key: string, last: () => boolean): Promise<void> {
	return navigator.locks.request('feybon-left', async () => {
		const left = shelfOf().read<Left>(key);
		if (!left) return;
		let done = Date.now() - left.at > LEFT_KEEP_MS;
		try {
			done = (await placeLeft(dv, left, last)) || done;
		} finally {
			if (done) shelfOf().remove(key);
		}
	});
}
/**
 * Where a closed tab's text goes; true when its record is done with. A deck that still holds the text the
 * closed tab started from takes it. One that changed since is not touched, because the text cannot say which lines the
 * closed tab typed: it goes to Version history.
 */
async function placeLeft(dv: DeckVault, { id, text, base, at }: Left, last: () => boolean): Promise<boolean> {
	// Deleted: not brought back, unless its Undo is still open.
	if (!shelfOf().loadIndex().some((e) => e.id === id)) return !shelfOf().stagedIds().has(id);
	if (shelfOf().hasLegacySource(id)) return false; // on its way in or out of the vault: the next page takes it
	const cur = (await dv.fullText(id)) ?? text;
	const takes = cur === text || shelfOf().fnv(cur) === base;
	// Saved either way: a tab that closed partway through a save had put its edit in the deck's history and not yet in
	// `deck.md`. Left behind, that file would hide the edit, or have the startup replay (`hydrate`) make it a second time.
	const { merged } = await dv.save(id, cur, takes ? text : cur);
	shelfOf().markVault(id, true);
	if (takes && shelfOf().shelf.get(id)?.text === text) landed(id, text, merged);
	if (!takes && !(await shelfOf().saveCheckpointDurably(id, text, LEFT_LABEL, at))) return false;
	if (last()) heardDeck(id, merged);
	return true;
}
/** The shelf's record of a save that landed: the vault holds `merged`, built from `source`. */
function landed(id: string, source: string, merged: string): void {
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
	lastSeq.set(id, n);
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
		leftLanded(id, n);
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
			landed(id, source, merged);
			landedKept(id, source, merged, n);
			leftLanded(id, n);
			// The cache says so at once, even with a newer save still queued: its base moves with `fromSum`, so a reload
			// that cuts the newer one off replays it onto what landed here.
			if (shelfOf().shelf.has(id)) shelfOf().writeBootCache(id);
			if (merged !== source && shelfOf().shelf.get(id)?.text === source) heardDeck(id, merged, source);
		} catch (error) {
			// Failed after the edit reached the doc (deck-vault `isHeld`): the doc holds it, and the next write carries it.
			if ((error as { deckHeld?: boolean } | null)?.deckHeld) held.add(id);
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
	shelfOf().shelf.set(id, { text, base: active && shelfOf().mergedListeners.size ? base : text });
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
	let live = false;
	const onChange = (id: string, op: Change['op'] = 'write', outside = false) => {
		noFile.delete(id); // its file changed: a lost deck may be read again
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
	hearLeft();
	await takeFree(dv);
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
			// The boot deck's last save never reached the vault (a reload cut it off): save it again from the vault's text,
			// and make any save typed since diff from there too, so the cut-off lines are not read as deleted.
			shelfOf().vaultText.set(id, text);
			failedBase.set(id, text);
			void queueSave(id, text, mine, true);
			continue;
		}
		// A save in flight read the vault before it landed: its result carries the merge, so the editor is not rolled
		// back to the text read here (the red team's finding 3). Or a kept copy of a deck switched away from is saved again.
		if (savingOrReplayed(id, text, unsaved[id])) continue;
		heardDeck(id, text);
	}
	dropStaleKept(Object.keys(unsaved).filter((id) => !unreadable.includes(id)));
	rewriteBootSlots();
	exposeShelfDrop();
	live = true;
	for (const id of heardEarly) onChange(id);
	takeAllLeft();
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
