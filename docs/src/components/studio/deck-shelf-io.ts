// The deck shelf's vault side (vault slice 3), loaded on first use: the shelf's hydration, each deck's ordered
// write queue, and the move's hand-overs. The synchronous half, and the guard, are in studio-store.ts.
// As built: engineering/decisions/2026-11-28-vault-slice-3-as-built.md.

import { normalizeSourceText } from '@/lib/normalize-source-text';
import type { Change } from '@/lib/vault';
import { shelfOf, TAB_LOCK, TYPED_PREFIX } from './deck-shelf-bridge';
import type { DeckVault, Edit } from './deck-vault';
import { DECKS } from './decks';
import { EARLY_PREFIX, type State } from './typed-early';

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
/** The same engine once it is loaded: an edit goes into it in the save's own turn (`queueSave`). */
let engine: DeckVault | null = null;
/** This tab's one deck engine (null with no vault). The move uses it too, so the tab holds one Web Lock slot. */
export function shelfEngine(): Promise<DeckVault | null> {
	engineP ??= (async () => {
		const [{ studioVault }, { DeckVault: Engine }, { typedRecords }] = await Promise.all([import('./media-vault'), import('./deck-vault'), import('./typed-records')]);
		const vault = await studioVault();
		if (!vault) return null;
		const pages = async () => new Set([...(await heldLocks())].filter((n) => n.startsWith(TAB_LOCK)).map((n) => n.slice(TAB_LOCK.length)));
		engine = new Engine({ vault, records: typedRecords({ early: shelfOf().early(), pages, session: typeof sessionStorage === 'undefined' ? undefined : sessionStorage, spare: shelfOf().BOOT_SRC_LS, full: shelfOf().noRoom }) });
		return engine;
	})().catch(() => {
		engineP = null;
		return null;
	});
	return engineP;
}

/** Where the version before kept saves of decks the person had switched away from, that the vault may not have got:
 *  `{ [id]: { text, base, by } }`, `by` the lock of the tab that kept it. Read once, into this version's records (`hydrate`). */
export const UNSAVED_LS = 'feybon-studio-unsaved';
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

/** Turn the saves an older version kept (`UNSAVED_LS`) into records, those of closed tabs. An open old tab's stay its own. */
async function takeOldKept(): Promise<void> {
	const all = shelfOf().read<Record<string, { text: string; base?: string; by?: string }>>(UNSAVED_LS);
	if (!all || typeof all !== 'object') return;
	const open = await heldLocks();
	const theirs = Object.entries(all).filter(([, k]) => k.by && open.has(k.by));
	for (const [id, k] of Object.entries(all)) if (k.base && !(k.by && open.has(k.by))) shelfOf().early().keepOld(id, k.base, normalizeSourceText(k.text));
	if (theirs.length) shelfOf().writeOrError(UNSAVED_LS, JSON.stringify(Object.fromEntries(theirs)));
	else shelfOf().remove(UNSAVED_LS);
}

/** Each deck's vault writes, in order. A save waits for the one before it, so its base is what that one left. */
const chains = new Map<string, Promise<void>>();
/** Each deck's landing that is queued last and has not started: a newer save rides with it (`queueSave`). */
const waiting = new Map<string, { edits: Edit[]; done: Promise<boolean> }>();
/** Each deck's work queued that is not a landing (a delete, an Undo): an edit typed after it goes in after it. */
const others = new Map<string, number>();
/** Each deck's landings that have not started. One that ends before them can lack what they carry (`lacks`). */
const coming = new Map<string, Set<{ edits: Edit[] }>>();
/** Whether `text`, just landed for `id`, lacks an edit made here: then it tells the editor nothing, and the landing that
 *  carries the edit does. An edit already in the doc when this one read it is no reason to wait: the wait can be long. */
const lacks = (dv: DeckVault, id: string, text: string | null): boolean => {
	const later = coming.get(id);
	if (!later?.size && !dv.hasWaiting(id)) return false;
	return dv.textOf(id) !== text || [...(later ?? [])].some((l) => l.edits.length > 0);
};
/** Decks with a `landRecords` queued that has not started: it takes in every record there is by then. */
const taking = new Set<string>();
/** Decks that changed in the vault while this page's own work on them was out. That work can have read them before the change,
 *  so they are read once it ends. */
const missed = new Set<string>();
/** Edits whose landing never started: the vault did not open. They go in with the next one. */
const unsent = new Map<string, Edit[]>();
/** Each deck's text as this tab last saved it. */
const lastSaved = new Map<string, string>();
let stopWatch: (() => void) | null = null;
let pagehideOn = false;

function queue(id: string, op: (dv: DeckVault) => Promise<void>, landing = false): Promise<void> {
	// Anything queued after a waiting landing runs after it, so a newer save may no longer ride with that one.
	waiting.delete(id);
	if (!landing) others.set(id, (others.get(id) ?? 0) + 1);
	const p = (chains.get(id) ?? Promise.resolve()).then(async () => {
		const dv = await shelfEngine();
		if (!dv) throw new Error('the storage vault did not open');
		await op(dv);
	});
	const settledP = p.catch(() => {}).then(() => {
		if (!landing) others.set(id, (others.get(id) ?? 1) - 1);
	});
	chains.set(id, settledP);
	void settledP.then(() => {
		if (chains.get(id) !== settledP) return;
		chains.delete(id);
		if (missed.delete(id)) readAgain?.(id);
	});
	return p;
}
export async function settled(): Promise<void> {
	while (chains.size) await Promise.all([...chains.values()]);
}
export function reset(): void {
	engineP = null;
	engine = null;
	chains.clear();
	waiting.clear();
	others.clear();
	unsent.clear();
	coming.clear();
	taking.clear();
	missed.clear();
	lastSaved.clear();
	rereading.clear();
	reads.clear();
	warnedLost.clear();
	noFile.clear();
	awaited.clear();
	arrivals.clear();
	if (onEntry) globalThis.removeEventListener?.('storage', onEntry);
	onEntry = null;
	undone.clear();
	stopWatch?.();
	stopWatch = null;
	readAgain = null;
}

/** Edits whose landing never started go into the doc before any newer one. */
function handIn(dv: DeckVault, id: string): void {
	for (const x of unsent.get(id) ?? []) dv.edit(id, x);
	unsent.delete(id);
}
/** Whether an edit of `id` from `base` goes into this page's doc at once, and into its record with it. Not when the doc shows
 *  another text and it is known how `base` is made: the doc can lack a closed page's lines that are in `base`, and an edit
 *  of those needs the letters they are (`Early`). */
export function takesEdit(id: string, base: string): boolean {
	if (engine?.textOf(id) !== base && shelfOf().early().originOf(id, base)) return false;
	return !!engine && !others.get(id) && !unsent.has(id) && !waiting.get(id)?.edits.length && engine.textOf(id) !== null;
}
/** The state `text` is of, when this page's doc has the deck and shows it. */
export const stateOf = (id: string, text: string): State | null => engine?.stateOf(id, text) ?? null;
/** Learn the state of the text `id` shows, for what is typed before its doc is open. */
export async function learnState(id: string): Promise<void> {
	const text = shelfOf().shelf.get(id)?.text;
	if (text === undefined || shelfOf().early().originOf(id, text)) return;
	const head = await (await shelfEngine())?.headAt(id, text).catch(() => null);
	if (!head || shelfOf().early().originOf(id, text)) return;
	shelfOf().early().know(id, text, { on: { head }, runs: [], from: '' }, shelfOf().shelf.get(id)?.base);
	if (shelfOf().shelf.get(id)?.text === text) shelfOf().writeBootCache(id); // the startup copy says so too
}
/** The startup copy of `id`, when this page has its text. */
const cache = (id: string): void => {
	if (shelfOf().shelf.has(id)) shelfOf().writeBootCache(id);
};
/** A save with no edit while a landing is out needs none of its own: the text is this tab's last save, or the vault's own. The
 *  Studio saves so each time the page hides, and the editor after each text it hears. Counted as something newer, it kept
 *  another tab's lines off the screen (`coming`), for good where the system stops the page every time it hides (iOS; #4693). */
function ridesWithOut(id: string, base: string, source: string): Promise<boolean> | undefined {
	if (base !== source || others.get(id) || unsent.has(id)) return;
	if (lastSaved.get(id) !== source && shelfOf().vaultText.get(id) !== source) return;
	return chains.get(id)?.then(() => {
		if (!engine?.hasWaiting(id)) return !!engine;
		// The vault refused it (a full disk, perhaps for a moment): this save tries again. Once: nothing is out by then.
		return lastSaved.get(id) === source ? queueSave(id, source, source) : false;
	});
}
/** Show what a save's landing gave, `merged`, unless it lacks something typed here since. */
function showLanded(dv: DeckVault, id: string, merged: string): void {
	const shown = shelfOf().shelf.get(id)?.text;
	if (lacks(dv, id, merged)) {
		if (!coming.get(id)?.size) landRecords(dv, id); // no landing waits that could carry it
	} else if (shown !== undefined && merged !== shown && shown === (lastSaved.get(id) ?? shown)) heardDeck(id, merged, lastSaved.get(id));
}
/**
 * Save `source` over `base`. The edit goes into this page's doc and its record at once, in this turn, when the doc is open
 * (deck-vault `edit`); the vault is written behind it. Resolves true when it landed there.
 *
 * ONE WAITING LANDING PER DECK. A landing is a full round trip of vault writes, seconds long on a loaded device, and the
 * autosave asks for one at each pause in typing. Run one by one, every text typed in between was written in full, and the
 * vault, the other tabs and Drive trailed the editor by the whole backlog (35 s for one typed line under load, the
 * index-hash diagnostic on #3581). A landing carries every edit made before it starts, so a save finds the waiting one and
 * rides with it. And a save of the text the vault already holds, with nothing waiting anywhere, writes nothing: another
 * tab's text, heard and echoed back by the editor.
 */
export function queueSave(id: string, base: string, source: string, early?: Edit['early']): Promise<boolean> {
	const e: Edit = { base, next: source, early };
	const rides = ridesWithOut(id, base, source);
	lastSaved.set(id, source);
	if (rides) return rides;
	const now = engine && !others.get(id) ? engine : null;
	const w = waiting.get(id);
	if (!chains.has(id) && !now?.hasWaiting(id) && shelfOf().vaultText.get(id) === source && base === source) {
		cache(id);
		return Promise.resolve(true);
	}
	if (now && !w?.edits.length) {
		handIn(now, id);
		now.edit(id, e);
	} else if (w) w.edits.push(e);
	if (w) return w.done;
	const mine = { edits: now ? [] : [e], done: Promise.resolve(true) };
	const later = coming.get(id) ?? new Set<{ edits: Edit[] }>();
	coming.set(id, later.add(mine));
	mine.done = queue(
		id,
		async (dv) => {
			// A landing waits for the shelf to read the vault, so the entries closed pages left are known first and go in ahead of
			// what was typed since (the red team's finding 2).
			await shelfOf().decksReady().catch(() => {});
			if (waiting.get(id) === mine) waiting.delete(id);
			later.delete(mine);
			handIn(dv, id);
			for (const x of mine.edits.splice(0)) dv.edit(id, x);
			const merged = await dv.land(id);
			if (merged === null) return; // the deck is gone and nothing was typed for it: nothing to tell
			shelfOf().vaultText.set(id, merged);
			cache(id);
			showLanded(dv, id, merged);
		},
		true,
	).then(
		() => true,
		(error) => {
			// A landing that never started (the vault did not open) leaves the wait here: its edits go in with the next one.
			if (waiting.get(id) === mine) waiting.delete(id);
			later.delete(mine);
			if (mine.edits.length) unsent.set(id, [...(unsent.get(id) ?? []), ...mine.edits.splice(0)]);
			shelfOf().reportSourceWriteError(id, error);
			return false;
		},
	);
	waiting.set(id, mine);
	return mine.done;
}
/** Whether `id` is in the deck list, to stay. What was typed for it and not saved is kept for as long as it is: with no file yet,
 *  that is all there is of a new deck whose page closed before its first save. A deleted deck is not listed. */
const listed = (id: string): boolean => !leavingList(id, shelfOf().stagedIds()) && shelfOf().loadIndex().some((x) => x.id === id);
/** Land what other pages left waiting for `id`, behind this page's own work on it, and show the result. */
function landRecords(dv: DeckVault, id: string): void {
	if (taking.has(id)) return;
	taking.add(id);
	let started = false;
	void queue(
		id,
		async () => {
			taking.delete(id);
			started = true;
			const text = await dv.land(id);
			// A new deck, saved here first. One deleted since is not: it is off the list, and marked it would show its old text as its name.
			if (text !== null && !shelfOf().isVaultDeck(id) && !shelfOf().stagedIds().has(id)) shelfOf().markVault(id, true);
			// What closed pages kept is in. A page that is still open can have words on this screen that the store refuses.
			const waits = dv.recordDecks().includes(id);
			const lines = shelfOf().early().borrowed(id, shelfOf().shelf.get(id)?.text, waits);
			if (lines && (await dv.textWith(id, lines, waits)) === null) return; // older than the screen: what is missing comes as another change
			const shown = shelfOf().shelf.get(id)?.text;
			if (text !== null && !lacks(dv, id, text) && (shown === undefined || shown === (lastSaved.get(id) ?? shown))) heardDeck(id, text, lastSaved.get(id));
		},
		true,
	).catch(() => void (started || taking.delete(id))); // the records stay where they are for the next landing
}
/** Waiting for a deck's text to come onto the shelf (`arrives`). */
const arrivals = new Set<() => void>();
/** How long a deck that is being opened waits for a page that still holds its text: one that closes lets go within seconds, a
 *  paused one may never. */
const ARRIVES_MS = 8_000;
/** Settles once the text of `id` is on the shelf. A deck with no file whose text waits in a record gets there as soon as the
 *  page that typed it is gone; at once when nothing waits, or after `ARRIVES_MS`. */
export async function arrives(id: string): Promise<void> {
	const dv = await shelfEngine();
	if (!dv?.recordDecks().includes(id)) return;
	await new Promise<void>((done) => {
		const end = () => {
			arrivals.delete(look);
			clearTimeout(timer);
			done();
		};
		const look = () => shelfOf().shelf.has(id) && end();
		const timer = setTimeout(end, ARRIVES_MS);
		arrivals.add(look);
		landRecords(dv, id);
		look(); // it can have come while the engine was on its way
	});
}
/** Pages with something waiting that were open when last seen. */
const awaited = new Set<string>();
let onEntry: ((e: StorageEvent) => void) | null = null;
/** Take in what a page leaves behind when it closes, without a reload or an edit here: its lock is free then. A page that had
 *  closed before its entry could be seen here gives its lock at once. */
function awaitPages(dv: DeckVault, pages: Iterable<string>): void {
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	if (!locks?.request) return;
	for (const page of pages) {
		if (awaited.has(page)) continue;
		awaited.add(page);
		void locks
			.request(TAB_LOCK + page, { mode: 'shared' }, () => {})
			.then(() => {
				awaited.delete(page);
				for (const id of dv.recordDecks(page)) if ((shelfOf().shelf.has(id) || listed(id)) && !shelfOf().hasLegacySource(id)) landRecords(dv, id);
			})
			.catch(() => {});
	}
}
/** Send a deck's files to the vault's Trash, after the work queued on it. */
export function removeDeck(id: string): void {
	void queue(id, (dv) => dv.remove(id)).catch(() => {});
}
/** The vault half of a purge (studio-store `purgeDeckDelete`): false when the vault did not take the remove, so the delete
 *  is not done. `kept` is asked under the deck's lock: true when the deck is no longer this purge's (another tab took the
 *  claim back, or ended it), and its files stay. `claim` runs first, under the move's own lock, held to the end: another
 *  tab that has that lock knows no purge is under way. What the claim wrote, that tab may not see yet: localStorage reaches
 *  other tabs late (200 ms under load), so a lock or the vault decides, never a stored flag alone. `gone` runs under the same lock, once its files are in the Trash.
 *  `text`: for a deck with no vault file of its own, written first so the remove sends it to the Trash. `typed`: the text
 *  is the deck's own (its key or shelf), not a canonical stand-in. `landed` hears the text the file holds after it. */
export async function endDeck(id: string, { claim, kept, gone, text, typed, landed }: { claim: () => boolean; kept: () => boolean; gone: () => void; text?: string; typed: boolean; landed: (text: string) => void }): Promise<boolean> {
	const move = async (dv: DeckVault): Promise<void> => {
		if (text !== undefined) {
			if (kept()) return;
			const was = await dv.readDeck(id);
			// No file: the text goes in. A file older than the deck's own text (a boot move's copy whose swap a save
			// refused) takes that text, so the Trash holds what the person last saw. A stand-in never replaces a file.
			if (was === null) await dv.save(id, text, text);
			else if (typed && was !== text) await dv.save(id, was, text);
			landed(was === null || typed ? text : was);
			// Delete everything may have ended the purge since: the file just written goes too.
			if (kept()) return dv.remove(id, { unless: () => shelfOf().isListed(id) });
		}
		await dv.remove(id, { unless: kept, gone });
	};
	const engine = await shelfEngine();
	if (!engine) return false;
	return engine.withMoveLock(id, async () => void (claim() && (await queue(id, move)))).then(
		() => true,
		(err) => {
			console.warn('feybon: a deleted deck could not go to the Trash yet; it stays in Deleted', err);
			return false;
		},
	);
}
/** Once no tab is moving the deck's files (a tab that closed holds no lock): true when they are in the Trash. */
export async function movedToTrash(id: string): Promise<boolean> {
	const dv = await shelfEngine();
	if (!dv) return false;
	return dv.withMoveLock(id, async () => (await dv.readDeck(id)) === null && (await dv.trashed(id)).some((p) => p.endsWith('.md')));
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
	missed.add(id); // a deck on its way to the Trash shows nothing it hears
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
			if (text) shelfOf().vaultText.set(id, (await dv.save(id, (await dv.readDeck(id)) ?? text, text)).merged);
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
	if (e?.text === text) return;
	// No entry: a deck this tab opened before anything saved it, so its editor shows the text it opened (#4603). With
	// neither, this tab never showed the deck's own text (it still waits for it, or the deck is not open), and the new text is the base.
	const base = from ?? e?.base ?? shelfOf().openedText.get(id) ?? text;
	shelfOf().openedText.delete(id); // the shelf entry set below names the base from here on
	// THIS tab's open deck, never the shared "last used" key: another tab's switch must not make this tab's deck look closed.
	const active = shelfOf().openDeckId() === id;
	// Also while the shell is not listening yet: its editor still shows `base`, and it hears this once it does (`onDeckMerged`).
	shelfOf().shelf.set(id, { text, base: active ? base : text });
	lastSaved.delete(id); // what is on the screen is no save of this tab's
	for (const look of arrivals) look();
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
	if (ok && chains.has(id)) missed.add(id);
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

/** What closed pages left for `id`, as the shelf is built: `found` when the vault has its file, `unread` when that could not be read. */
function landOrExpire(dv: DeckVault, id: string, found: boolean, unread: boolean): void {
	if (!found && !shelfOf().loadIndex().some((x) => x.id === id)) void dv.expireRecords(id);
	else if ((found || listed(id)) && !unread && !shelfOf().hasLegacySource(id)) landRecords(dv, id);
}
/** Show the text the first read gave for `id`, unless this tab has something newer. `again` takes a deck that is read once more. */
function showRead(dv: DeckVault, id: string, text: string, { recorded, again }: { recorded: ReadonlySet<string>; again: Set<string> }): void {
	const { shelf, hasLegacySource } = shelfOf();
	if (hasLegacySource(id)) return;
	// A save in flight read the vault before it landed: its result carries the merge, so the editor is not rolled
	// back to the text read here (the red team's finding 3).
	if (chains.has(id)) return;
	// The text shown may be one another page could not save: the landing puts it in the vault, and shows the result.
	if (recorded.has(id) && shelf.has(id)) return;
	// This page has the deck open already, without what this text holds: it is read as any change is (`hear`), into the doc first.
	if ((dv.textOf(id) ?? text) !== text) return void again.add(id);
	heardDeck(id, text);
}

/** Take the vault's mark off the decks in `index` it has no file of. True when there was one. */
function unmarkGone(dv: DeckVault, index: ReturnType<ReturnType<typeof shelfOf>['loadIndex']>, { texts, unreadable }: Awaited<ReturnType<DeckVault['readAll']>>): boolean {
	let changed = false;
	const left = new Set(dv.recordDecks());
	// A mark with no file: the deck was deleted in another tab, or never written. An unreadable file keeps its mark.
	for (const e of index) {
		// Not one saved while the vault was being read (it has a shelf entry or a write in flight): its file is coming.
		// Nor one with a record waiting: that is a new deck's first text (`listed`).
		if (e.vault && !texts.has(e.id) && !left.has(e.id) && !unreadable.includes(e.id) && !shelfOf().unmarked.has(e.id) && !shelfOf().shelf.has(e.id) && !chains.has(e.id)) {
			delete e.vault;
			changed = true;
		}
	}
	return changed;
}

export async function hydrate(): Promise<void> {
	noFile.clear(); // the shelf is read again: so may every lost deck be
	shelfOf().seedBoot(); // the startup copy is on the shelf first; one an older version left goes into a record there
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
		if (chains.has(id)) missed.add(id);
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
			if (!settleRead(id, n, true) || chains.has(id)) return;
			// This page has something the vault lacks: a save the store refused, or a break it put in as it read this. It lands
			// first, and shows what comes of it: nothing it hears would be shown before. Not for a deck that was deleted elsewhere and
			// is back: it is not in the list, and the read below lists it again, with what waits.
			if (t !== null && dv.hasWaiting(id) && (listed || shelfOf().shelf.has(id))) return landRecords(dv, id);
			if (shelfOf().shelf.get(id)?.text !== seen) return;
			if (t === null) {
				// Deleted on another device or in another tab, while this shelf listed it.
				if (op === 'remove' && listed) heardRemoved(id, outside);
				return;
			}
			if (shelfOf().hasLegacySource(id)) return;
			if (shelfOf().isVaultDeck(id)) heardDeck(id, t);
			// A deck this shelf has never listed: sync brought it from another device (slice 6). Read the shelf again,
			// which gives it an index entry.
			else if (!shelfOf().loadIndex().some((x) => x.id === id)) rehydrateSoon();
		};
		void dv
			.hear(id)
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
	if (unmarkGone(dv, index, { texts, unreadable })) changed = true;
	if (changed) {
		shelfOf().saveIndex(index);
		listChanged(); // a deck sync brought shows in the open Studio's list now (S6c)
	}
	await takeOldKept();
	const recorded = new Set(dv.recordDecks());
	await shelfHold();
	for (const [id, text] of texts) showRead(dv, id, text, { recorded, again: heardEarly });
	// What other pages typed and could not save. Never waited for: a paused tab may hold the deck's lock.
	for (const id of recorded) landOrExpire(dv, id, texts.has(id), unreadable.includes(id));
	awaitPages(dv, dv.recordPages());
	if (!onEntry && typeof addEventListener === 'function') {
		onEntry = (e) => {
			const prefix = e.newValue && [TYPED_PREFIX, EARLY_PREFIX].find((p) => e.key?.startsWith(p));
			// Another tab moved a deck into the vault: what this tab ignored while the key was there is read now.
			const moved = e.newValue === null && e.key?.startsWith(shelfOf().SRC_PREFIX) && e.key.slice(shelfOf().SRC_PREFIX.length);
			if (moved && shelfOf().isVaultDeck(moved)) readAgain?.(moved);
			if (prefix) awaitPages(dv, [(e.key as string).slice(prefix.length).split('-')[0]]);
		};
		addEventListener('storage', onEntry);
	}
	rewriteBootSlots();
	const shown = shelfOf().openDeckId();
	if (shown) void learnState(shown);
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

/** The page is shown again. A hidden page can be stopped, as iOS does, and miss what another tab said meanwhile: its decks
 *  are read again, and so are the entries of pages that closed. An edit the vault refused is tried again. */
function comeBack(dv: DeckVault): Promise<void> {
	const open = shelfOf().openDeckId();
	const look = (id: string) => {
		if (dv.hasWaiting(id)) landRecords(dv, id);
		readAgain?.(id);
	};
	if (open) look(open);
	for (const id of shelfOf().shelf.keys()) if (id !== open) look(id);
	awaitPages(dv, dv.recordPages());
	return dv.promoteAll();
}

/** The shelf's part in the page's visibility (#4314): the device id, slot and leftovers taken now, while the page is
 *  visible, not by a save as it hides; and a new look and promotion on the page's return. */
function wireShelfVisibility(): void {
	if (typeof document === 'undefined') return;
	if (document.visibilityState !== 'hidden') void shelfEngine().then((e) => e?.warm()).catch(() => {});
	promoteOnReturn(document, () => void shelfEngine().then((e) => e && comeBack(e)).catch(() => {}));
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
					const t = await dv.hear(id).catch(() => null);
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
	// The mark first: with no room for it the key stays, or nothing would say that the deck is in the vault.
	shelfOf().markVault(id, true);
	if (!shelfOf().isVaultDeck(id)) return false;
	// The key may hold what another tab typed over this editor's text: the editor hears it, as from the vault (`heardDeck`).
	// Taken without a word, the next save here deleted it (#4728).
	const base = (shelfOf().openDeckId() === id ? shelfOf().openedText.get(id) : undefined) ?? text; // '' is a new deck's text
	shelfOf().openedText.delete(id);
	shelfOf().shelf.set(id, { text, base });
	shelfOf().vaultText.set(id, text);
	shelfOf().recordListTitles({ [id]: shelfOf().heardEntry(id, JSON.stringify(text).length, text) });
	shelfOf().remove(shelfOf().SRC_PREFIX + id);
	shelfOf().writeBootCache(id);
	if (base !== text) for (const fn of shelfOf().mergedListeners) fn({ deckId: id, from: base, text });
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
