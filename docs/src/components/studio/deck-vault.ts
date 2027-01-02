// Decks in the storage vault, in their final form (design §6.4, slice 3). As built:
// engineering/decisions/2026-11-28-vault-slice-3-as-built.md.
//
// THE FILES, per deck (`id` is the deck's stable id; human names arrive with sync, as an index-only move):
//   Decks/<id>.md                                   the readable copy: the merged doc's text, LF, no BOM
//   .feybon/decks/<id>/base-<sha256>.yjs           the doc the deck started from (the move, or its first save)
//   .feybon/decks/<id>/updates/<device>-<seq>.yjsu one device's edits, at most one file a minute
//   .feybon/decks/<id>/pending/<device>-<slot>.yjsu this tab's edits since its last update file, rewritten on
//                                                   every save, so a closed tab loses nothing; local only
//   .feybon/decks/<id>/head.json                   the stamp: sha256 of deck.md's text and the doc snapshot it
//                                                   was written from (the chained base for an outside edit)
//   .feybon/decks/<id>/answered.json               the last review of an outside edit answered here; local only
//
// A SAVE, under the deck's Web Lock: catch up on every file another tab wrote, merge three-way against the
// text this tab last had (deck-doc `localSave`), write the pending file, then head.json, then deck.md. The
// order is the crash rule: deck.md never holds text the doc files lack, and the stamp always knows deck.md (as
// the text it stamps, or as `prev`, the text it replaces: S6c). So a deck.md that differs from the doc with a
// stamp that knows neither is an edit made outside Feybon, and one the stamp knows but that trails the doc is
// one a tab could not finish writing.
//
// Yjs (~90 KB) loads with this module, which the store imports on first use: the Studio's eager bundle
// carries none of it (check:route-budget).

import { b64, unb64 } from '@/lib/base64';
import { normalizeSourceText } from '@/lib/normalize-source-text';
import type { Change, Entry, Vault } from '@/lib/vault';
import { defaultLocks } from '@/lib/vault/backing';
import { adoptChain, adoptOutside, applied, appliedApart, clientIdFor, clocksAt, clocksOf, compactDoc, covers, type DeckDoc, docText, encodeDoc, firstVersion, fits, hasPending, headOf, holds, type Joined, joinedIn, lessTakenBack, loadDoc, localSave, mergeUpdates, onlyOnce, pageClient, partLines, playSteps, textAt, applyUpdate as yApply } from '@/lib/vault/deck-doc';
import { sha256 } from '@/lib/vault/path';
import { cutsId, idsOf, type Step, stepped, stepsOf } from '@/lib/vault/text-steps';
import { parseReview, type ReviewRecord, reviewPath } from './outside-review';
import { type Early, OLD, type State, sumOf } from './typed-early';
import type { TypedRecord, TypedRecords, Waiting } from './typed-records';

export const DECKS_DIR = 'Decks';
export const deckPath = (id: string) => `${DECKS_DIR}/${id}.md`;
export const deckMetaDir = (id: string) => `.feybon/decks/${id}`;
/** Whether a file `open`'s doc was built from is no longer in the vault. */
const gone = (open: Open, files: readonly Entry[], mine: string): boolean => {
	const here = new Set(files.map((e) => e.path));
	return [...open.seen.keys()].some((p) => p !== mine && !here.has(p));
};
/** A file as it was read: a pending file is written again and again, so how far it went is kept too. */
type Read = { revision: number; to?: Map<number, number> };
const read = (e: Entry, bytes: Uint8Array): Read => ({ revision: e.revision, ...(e.path.includes('/pending/') && { to: clocksOf(bytes) }) });
/** Whether one of `fresh` took the place of a pending file this doc has read, and lost some of it: its page has the deck on
 *  another history now. (An edit a page promotes leaves its pending file for an update file, which is fresh too.) */
const rewritten = (open: Open, fresh: readonly Entry[], bytes: readonly Uint8Array[]): boolean => {
	const now = new Map<number, number>();
	for (const u of bytes) for (const [c, n] of clocksOf(u)) now.set(c, Math.max(n, now.get(c) ?? 0));
	return fresh.some((e) => [...(open.seen.get(e.path)?.to ?? [])].some(([c, n]) => (now.get(c) ?? 0) < n));
};
const headPath = (id: string) => `${deckMetaDir(id)}/head.json`;
const answeredPath = (id: string) => `${deckMetaDir(id)}/answered.json`;
/** An edit becomes an update file, which sync can send, within this long of its save, and a tab writes at most one
 *  update file per deck this often (§6.4 as amended by S6c, the sync recovery point: was one a minute). The pending
 *  file carries the edits in between, so a closed tab loses nothing. */
export const PROMOTE_MS = 4_000;
/** `bytes`, the content of `fresh`, is in `open`'s doc now. */
const markRead = (open: Open, fresh: readonly Entry[], bytes: readonly Uint8Array[]): void => {
	for (const [i, e] of fresh.entries()) open.seen.set(e.path, read(e, bytes[i]));
};
/** With nothing typed that is not saved, what is typed next stands on the doc as it is now. */
const rebase = (open: Open): void => {
	if (open.own.length === open.level) open.base = docText(open.doc);
};
/** Web Lock slots a tab may hold, which name its pending files; a tab past the last one uses a random name. */
const SLOTS = 64;

const enc = new TextEncoder();
const shaText = (text: string) => sha256(enc.encode(text));
const codeOf = (err: unknown): string | undefined => (err as { code?: string } | null)?.code;
const notFound = (err: unknown) => {
	if (codeOf(err) !== 'not-found') throw err;
};
async function bytesOf(vault: Vault, path: string): Promise<Uint8Array> {
	return new Uint8Array(await (await vault.read(path)).arrayBuffer());
}

/** The stamp: the sha256 of deck.md's text and the doc snapshot it was written from. `prev` is the stamp of the deck.md
 *  this one replaces, kept until deck.md is written (S6c's crash rule, `writeReadable`).
 *  `texts`: what deck.md held before, oldest first (`sumOf`), for `alreadySaved`. */
type Head = { sha256: string; head: string; prev?: { sha256: string; head: string }; texts?: string[] };
/** How many earlier texts a stamp names: more saves than other pages make while one page waits for the deck's lock. */
const TEXTS_KEPT = 20;
/** Whether deck.md held the text `sum` after it last held `from`. `texts` ends with the text it holds now. */
const savedSince = (texts: readonly string[], { from, sum }: { from: string; sum: string }): boolean => {
	const was = texts.lastIndexOf(from);
	return sum === texts[texts.length - 1] || (was >= 0 && texts.lastIndexOf(sum) > was);
};
/** This tab's device id, its Web Lock slot, and the name of its pending files (the slot, or random without one). */
type Me = { device: string; slot: number | null; name: string };
type Open = {
	doc: DeckDoc;
	/** Every doc file this tab has applied, by path → revision, so catching up reads only what changed. */
	seen: Map<string, Read>;
	/** This tab's own updates since its last update file. An edit can add one at any moment, also while a write is out. */
	own: Uint8Array[];
	/** How many of `own` the pending file holds. */
	kept: number;
	/** How many of `own` deck.md holds too: the rest is what this page's record carries (typed-records.ts). */
	level: number;
	/** deck.md lacks an edit this doc holds, whether or not a doc file has it already. */
	behind: boolean;
	/** The text this page last landed or heard: what its waiting edits were typed on. */
	base: string;
	/** This page's whole text at its last edit and the text its waiting edits started on, before another page's are read in. */
	sent: { from: string; sum: string };
	/** Loaded and level with deck.md: from here on an edit goes straight in (`edit`). */
	ready: boolean;
	promotedAt: number;
	/** When the oldest edit in `own` was saved: null when `own` is empty. */
	since: number | null;
	/** The armed promotion timer, or null. */
	timer: unknown;
	/** Early entries whose edits this doc holds, until its own entry holds them too. */
	took?: Set<Early>;
};

/** Timers for the promotion; injected by tests so time moves only when they say. */
export type DeckTimers = { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
const realTimers: DeckTimers = {
	setTimeout(fn, ms) {
		const h = setTimeout(fn, ms) as unknown as { unref?: () => void };
		h.unref?.(); // Node only: a test that ends never waits on a promotion
		return h;
	},
	clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export type DeckVaultDeps = {
	vault: Vault & { deviceId(): Promise<string>; nextSeq(): Promise<number> };
	/** Test seam: the tab's slot, instead of a Web Lock. */
	slot?: number | null;
	now?: () => number;
	timers?: DeckTimers;
	/** Test seam: whether the page is hidden. A hidden page starts no promotion (#4314); the page's return does it. */
	hidden?: () => boolean;
	/** Where what is typed and not in the vault yet waits, and other pages' entries are found. */
	records?: TypedRecords;
};
/** One edit: `next`, typed over `base`, the text this page last had for the deck. `early`: the page's record that holds it as
 *  steps, when it was typed before the doc could take it. */
export type Edit = { base: string; next: string; early?: Early };

export type DeckWrite = {
	/** The doc's text after the save: the saved text, unless another tab changed the deck since this tab's base. */
	merged: string;
};

/** `runs` as `head` has them: the steps that are in it, and the runs without those. */
function partRuns(head: Uint8Array, runs: Early['runs']): { shown: Step[]; left: Early['runs'] } {
	const clocks = clocksAt(head);
	const shown: Step[] = [];
	const left = runs.flatMap(({ by, steps }) => {
		let has = idsOf(by).reduce((n, id) => n + (clocks.get(id) ?? 0), 0);
		let cuts = clocks.get(cutsId(by) ?? -1) ?? 0;
		const n = steps.reduce((n, [, , add], i) => (add ? (has > 0 ? ((has -= add.length), i + 1) : n) : cuts-- > 0 ? i + 1 : n), 0);
		shown.push(...steps.slice(0, n));
		return n < steps.length ? [{ by, steps: steps.slice(n) }] : [];
	});
	return { shown, left };
}
const playOn = (doc: DeckDoc, { head, view }: State, runs: Early['runs']): Uint8Array | null => playSteps(doc, unb64(head), partRuns(unb64(head), runs).left, view);
/** Steps typed on a text the deck's history does not have: its first version was made of another one (a built-in deck another
 *  tab had changed by then). They stand on what `doc` is now, seen from that text. */
function behind(doc: DeckDoc, on: string, runs: Early['runs']): State {
	const head = headOf(doc);
	return { head: b64(head), view: stepsOf(docText(doc), partRuns(head, runs).shown.reduce(stepped, on)) };
}
type VaultText = { doc: DeckDoc; text: string; texts: string[] };
/** Whether `to` is `from` with one stretch put in. */
function onlyAdds(from: string, to: string): boolean {
	let a = 0;
	while (a < from.length && from[a] === to[a]) a++;
	return to.length > from.length && to.endsWith(from.slice(a));
}
/** `update` holds only what the vault's text has already: what to apply after it so the text stays as the vault has it. Never
 *  "delete what `update` added": some of its letters can be the vault's own copy (#4693, the plan's review). A line
 *  `update` puts in and takes out again stays out: another page can have saved it in between. */
function alreadySaved(vault: VaultText, update: Uint8Array): Uint8Array | null {
	if (!fits(vault.doc, update)) return null;
	const want = lessTakenBack(vault.doc, update);
	// Its own copy of a line goes, by its letters: told by the text alone, it could be the other tab's, which that one types on beside.
	const cuts = [onlyOnce(vault.doc, update), localSave(vault.doc, docText(vault.doc), want).delta].filter((u) => u !== null);
	return cuts.length ? mergeUpdates(cuts) : null;
}

/**
 * One tab's view of the decks in the vault. Each deck's doc is opened on its first save in this tab (boot reads
 * only the deck.md files), and kept open.
 */
export class DeckVault {
	readonly vault: DeckVaultDeps['vault'];
	private readonly now: () => number;
	private readonly timers: DeckTimers;
	private readonly locks = defaultLocks();
	private readonly docs = new Map<string, Promise<Open>>();
	private identity: Promise<Me> | null = null;
	private slot?: ReturnType<typeof takeSlot>;
	/** The identity once known, and each deck's doc once open: read synchronously by `unsaved`. */
	private known: Me | null = null;
	private readonly opened = new Map<string, Open>();
	/** Edits of a doc that was closed before the vault held them: the next opening of the deck takes them back first. */
	private readonly waiting = new Map<string, { own: Uint8Array[]; text: string; base: string }>();
	/** Edits typed before the deck's doc was open, oldest first. */
	private readonly early = new Map<string, Edit[]>();
	/** When this tab last looked for pending files a closed tab left (`promoteDue`). */
	private orphansAt = Number.NEGATIVE_INFINITY;
	/** Timer promotions in flight: tests wait for none before they move their clock (HARD RULE #32). */
	private promoting = 0;
	/** Decks this page typed in, since `remove` last looked. */
	private readonly typedIn = new Set<string>();
	/** Per deck, the other pages' records this page has taken in, by key: the text it saw, so one is not worked through twice. */
	private readonly taken = new Map<string, Map<string, string>>();
	private readonly records: TypedRecords | undefined;
	/** How each of this page's early records went into a doc. One way for good: steps and a merge by text name the letters apart. */
	private readonly went = new WeakMap<Early, 'steps' | 'text'>();
	private readonly slotOverride: number | null | undefined;

	constructor(deps: DeckVaultDeps) {
		this.vault = deps.vault;
		this.now = deps.now ?? Date.now;
		this.timers = deps.timers ?? realTimers;
		this.slotOverride = deps.slot;
		this.records = deps.records;
		this.hidden = deps.hidden ?? (() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
	}

	/** Whether the page is hidden: then no promotion starts. A promotion takes the vault's next sequence number, a
	 *  readwrite on the vault index's `meta` store, and on iOS a page frozen or torn down right after hiding never
	 *  finished it, which hung the next Studio page's vault open (#4314). Pending edits wait in their pending file, which
	 *  every tab reads, and are promoted when the page is shown again (deck-shelf-io `promoteOnReturn`). */
	private readonly hidden: () => boolean;

	/** Take this tab's device id, slot and leftovers now, while the page is visible (#4314): the first save otherwise
	 *  pays for it, and the first save can be the flush as the page hides. */
	async warm(): Promise<void> {
		await this.me();
	}

	/** Every deck.md in the vault: the shelf's hydration. A file that cannot be read is left out and named. */
	async readAll(): Promise<{ texts: Map<string, string>; unreadable: string[] }> {
		const texts = new Map<string, string>();
		const unreadable: string[] = [];
		for (const e of await this.vault.list(DECKS_DIR)) {
			const m = /^Decks\/(.+)\.md$/.exec(e.path);
			if (!m) continue;
			try {
				// An ingest boundary: a deck.md written outside Feybon may carry CRLF or a BOM (design §6.4, normalized text).
				texts.set(m[1], normalizeSourceText(await (await this.vault.read(e.path)).text()));
			} catch {
				unreadable.push(m[1]);
			}
		}
		return { texts, unreadable };
	}

	async readDeck(id: string): Promise<string | null> {
		try {
			return normalizeSourceText(await (await this.vault.read(deckPath(id))).text());
		} catch (err) {
			notFound(err);
			return null;
		}
	}

	private me(): Promise<Me> {
		this.identity ??= (async () => {
			const device = await this.vault.deviceId();
			const slot = this.slotOverride !== undefined ? this.slotOverride : await (this.slot ??= takeSlot());
			if (slot !== null) await this.adoptLeftovers(device, slot);
			this.known = { device, slot, name: slot === null ? `c${pageClient()}` : String(slot) };
			return this.known;
		})();
		// A store with no room now can have some later: the next save asks again, with the slot this tab has.
		this.identity.catch(() => void (this.identity = null));
		return this.identity;
	}

	/** A slot's previous holder may have closed with edits only in its pending files: make them update files. Also any
	 *  other slot no tab holds now (S6c): a tab that closed while another lived would otherwise leave its edits here, unsent,
	 *  until some later tab took its slot. Two tabs adopting one file write the same bytes twice, which merge as one. */
	private async adoptLeftovers(device: string, slot: number | null): Promise<void> {
		const free = await freeSlots();
		const all = await this.vault.list('.feybon/decks', { recursive: true }).catch(() => []);
		for (const e of all) {
			const m = /^\.feybon\/decks\/(.+)\/pending\/(.+)-(\d+)\.yjsu$/.exec(e.path);
			if (!m || m[2] !== device || (Number(m[3]) !== slot && !free?.has(Number(m[3])))) continue;
			await this.withDeckLock(m[1], async () => {
				const bytes = await bytesOf(this.vault, e.path).catch(() => null);
				if (!bytes) return; // gone, or it could not be read this time: then it stays for the next page
				if (bytes.length) await this.vault.write(`${deckMetaDir(m[1])}/updates/${device}-${seqName(await this.vault.nextSeq())}.yjsu`, bytes);
				// Bookkeeping, not a delete: its edits now live in the update file, so it never waits in the Trash.
				await this.vault.remove(e.path, { trash: false }).catch(notFound);
			});
		}
	}

	/** True while a timer promotion is working, for tests that move a controlled clock. */
	busy(): boolean {
		return this.promoting > 0;
	}

	/** Close `id`'s doc in this tab: its promotion timer goes with it. Edits the vault does not hold wait for the next
	 *  opening, unless `drop` (the deck or its history was deleted). */
	private forget(id: string, drop = false, keepEarly = false): void {
		const open = this.opened.get(id);
		if (open?.timer != null) this.timers.clearTimeout(open.timer);
		if (drop) {
			this.waiting.delete(id);
			if (!keepEarly) this.early.delete(id);
			this.records?.keep(id, null);
			if (open?.took) this.records?.early.took(id, open.took, (e) => this.went.get(e) === 'steps');
		} else if (open?.own.length) this.waiting.set(id, { own: open.own, text: docText(open.doc), base: open.base });
		this.opened.delete(id);
		this.docs.delete(id);
		this.taken.delete(id); // a new doc may not hold them
	}

	private pendingPath(id: string, me: Me) {
		return `${deckMetaDir(id)}/pending/${me.device}-${me.name}.yjsu`;
	}

	withDeckLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
		return this.locks.request(`feybon-deck-doc:${id}`, 'exclusive', fn);
	}

	private async hasFiles(id: string): Promise<boolean> {
		const files = await this.vault.list(deckMetaDir(id), { recursive: true });
		return files.some((e) => BASE_RE.test(e.path)) || (files.some((e) => DOC_RE.test(e.path)) && (await this.loadOpen(id, '')).seen.size > 0);
	}
	private nothing(): Open {
		return { doc: loadDoc(pageClient(), null, []).doc, seen: new Map(), own: [], kept: 0, level: 0, behind: false, base: '', sent: { from: '', sum: '' }, ready: false, promotedAt: 0, since: null, timer: null };
	}
	/** Held for the whole of a purge, from its claim to the files in the Trash (deck-shelf-io `endDeck`). Apart from the
	 *  deck's own lock, which a purge takes only when the saves queued before it are done. */
	withMoveLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
		return this.locks.request(`feybon-deck-move:${id}`, 'exclusive', fn);
	}

	/** Apply every doc file of `id` this tab has not seen yet (another tab's pending and update files). A deck with
	 *  no base is fine: its first save's update is the whole text, and a later compaction (slice 6) makes the base. */
	private async catchUp(id: string, open: Open, mine: string, everyPage = false): Promise<void> {
		await this.readFiles(id, open, mine);
		await this.takeRecords(id, open, everyPage ? 'every' : 'closed');
	}
	/** The deck's doc files, and those `open` has not read yet. Read first and applied in one go, so an edit made while a read
	 *  is out never lands on half of them. */
	private async unread(id: string, open: Open, mine: string) {
		const files = await this.vault.list(deckMetaDir(id), { recursive: true });
		const fresh = files.filter((e) => DOC_RE.test(e.path) && e.path !== mine && open.seen.get(e.path)?.revision !== e.revision);
		return { files, fresh, bytes: await Promise.all(fresh.map((e) => bytesOf(this.vault, e.path))) };
	}
	/** Files are in the doc, which was at `had`. A break they were short of is this page's to save (`appliedApart`). */
	private heard(id: string, open: Open, had: Joined): void {
		rebase(open);
		for (const u of partLines(open.doc, had)) this.hold(id, open, u);
	}
	private async readFiles(id: string, open: Open, mine: string): Promise<void> {
		const { files, fresh, bytes } = await this.unread(id, open, mine);
		if ((gone(open, files, mine) || rewritten(open, fresh, bytes)) && !(await this.reread(id, open, mine))) return this.toNewHistory(id, open, mine);
		// Every new file first: the list is in path order, not causal order, and Yjs parks an early update until what it
		// depends on arrives. Only what is still pending after all of them is from history this doc lacks.
		const had = joinedIn(open.doc);
		for (const u of bytes) yApply(open.doc, u);
		if (!hasPending(open.doc)) {
			if (docText(open.doc) !== '' || files.some((e) => BASE_RE.test(e.path))) markRead(open, fresh, bytes);
			this.heard(id, open, had);
			return;
		}
		// Finding 2b-ii: reopen from the files, which sets the stray update aside (and never marks it seen), and keep
		// this tab's own edits, which the files may not hold yet.
		const re = await this.loadOpen(id, mine);
		open.doc = re.doc;
		open.seen = re.seen;
		for (const u of open.own) yApply(open.doc, u);
	}
	/** The deck has a new history (it was deleted and made again, or `dropHistory`): applied to this doc it would double the
	 *  text. Only what was typed here since the last landing goes across, as text. */
	private async toNewHistory(id: string, open: Open, mine: string): Promise<void> {
		const re = await this.loadOpen(id, mine);
		const text = docText(open.doc);
		open.doc = re.doc;
		open.seen = re.seen;
		this.taken.delete(id);
		open.own = re.own;
		open.kept = open.level = 0;
		if (!re.seen.size) {
			// Nothing of the deck is left but files that need what is gone: as in `land`, deck.md or this text starts it again.
			const whole = (await this.readDeck(id)) === null;
			if (open.behind) this.wait(id, [{ base: whole ? text : open.base, next: text }], true);
			open.behind = false;
			return this.reconcile(id, open, mine);
		}
		const { delta } = localSave(open.doc, open.base, text);
		if (delta) this.hold(id, open, delta);
		else open.behind = true; // deck.md may trail the new history
	}

	/** Take in what closed pages typed and could not save: their text is this page's to save now. An open page saves its own,
	 *  unless `every` page's is asked for (the deck is being deleted), or what is in every page's `docs`: taken in twice, that is
	 *  there once. (Steps no doc has yet can still change, `restand`.) A record that does not fit this deck's history is left where it is. */
	private async takeRecords(id: string, open: Open, from: 'closed' | 'every' | 'docs' = 'closed'): Promise<void> {
		const found = from === 'closed' ? await this.leftFor(id, open) : this.records?.others(id).filter((r) => from === 'every' || r.update);
		if (!found?.length) return;
		const vault = await this.vaultNow(id);
		const taken = this.taken.get(id) ?? new Map<string, string>();
		this.taken.set(id, taken);
		let torn = false;
		for (const r of found) {
			if (taken.get(r.key) === r.raw) continue;
			try {
				const { updates, whole } = await this.fitted(id, open, r, from === 'closed');
				if (!whole) this.records?.expire(r);
				if (updates.length) this.takeRecord(id, open, r, updates, whole ? vault : null);
				if (whole) taken.set(r.key, r.raw);
			} catch (err) {
				console.warn(`feybon: an entry of another tab cannot be read (${r.key})`, err); // it must not stop this deck's saves
				torn = true;
			}
		}
		if (torn && this.records?.early.rescue(id)) await this.takeRecords(id, open, from);
	}
	/** What closed pages left for `open`. Nothing yet for a deck with no file: it starts with its first version (`land`), for
	 *  without one its files read as strays of a deleted deck once it is emptied. */
	private async leftFor(id: string, open: Open): Promise<TypedRecord[] | undefined> {
		return open.seen.size || open.own.length ? this.records?.closed(id) : undefined;
	}
	/** Give the deck the first version `text`, and `open` its doc. */
	private async startOn(id: string, open: Open, mine: string, text: string): Promise<void> {
		await this.writeFirst(id, text, text);
		const { doc, seen, base } = await this.loadOpen(id, mine);
		Object.assign(open, { doc, seen, base });
	}
	/** A deck with no file, whose pages closed before its first save: their records are all there is of it. Its first version is
	 *  the text they typed on. A record that names a state is of a deck that had files, so it was deleted, and starts nothing. */
	private async fromRecords(id: string, open: Open, mine: string): Promise<void> {
		const found = (await this.records?.closed(id)) ?? [];
		const on = found.flatMap((r) => (r.steps && 'text' in r.steps[0].on ? [r.steps[0].on.text] : []));
		if (!on.length) return;
		await this.startOn(id, open, mine, on.includes('') ? '' : on[0]);
		await this.takeRecords(id, open);
	}
	/** Put a record's updates in the doc. `vault`: what the vault holds, when the updates are all of the record. */
	private takeRecord(id: string, open: Open, r: TypedRecord, updates: Uint8Array[], vault: VaultText | null): void {
		// `from` and `sum` are of its last run of edits, so with an earlier one in it they do not speak for the whole entry.
		const back = vault && (r.steps?.length ?? 1) === 1 && savedSince(vault.texts, r) ? alreadySaved(vault, mergeUpdates(updates)) : null;
		const brought = [...updates, back].flatMap((u) => this.takeIn(id, open, u));
		// Only what it brought can go again. What the files had already is the copy others go by: this page's own goes beside that one
		// (`dropSaved`), and with both gone the line is lost.
		if (!back && brought.length) this.once(id, open, mergeUpdates(brought));
	}
	/** What `update` and another tab both put in, at once and in one place, stays there once (deck-doc `onlyOnce`). */
	private once(id: string, open: Open, update: Uint8Array | null): void {
		const cut = update && onlyOnce(open.doc, update);
		if (cut) this.hold(id, open, cut);
	}
	/** Another page's update, in this doc now: what it adds here is this page's to save. */
	private takeIn(id: string, open: Open, update: Uint8Array | null): Uint8Array[] {
		const deltas = update ? appliedApart(open.doc, update) : [];
		for (const delta of deltas) this.hold(id, open, delta);
		return deltas;
	}
	/** What `r` adds to `open`'s doc. `whole`: that is all of it, so the entry can go once this is saved. */
	private async fitted(id: string, open: Open, r: TypedRecord, closed: boolean): Promise<{ updates: Uint8Array[]; whole: boolean }> {
		if (!r.steps) return { updates: fits(open.doc, r.update) ? [r.update] : [], whole: fits(open.doc, r.update) };
		const [{ on, runs }] = r.steps;
		if (runs[0]?.by === OLD && 'text' in on) return this.fromOld(id, r, on.text, runs[0].steps[0][2], await this.stamped(id));
		return this.played(open, r.steps, closed ? (await this.loadOpen(id, '')).doc : null);
	}
	/** An older version's copy of `text`, typed on a text that hashes to `base`. It names no letters, so it can be told from what
	 *  was saved and deleted since only by the texts, and it is asked once: it goes in when the deck still is the text it was
	 *  typed on, in deck.md or in the doc files, as that version did at its start. */
	private async fromOld(id: string, r: TypedRecord, base: string, text: string, stamped: { text: string; head: Uint8Array } | null): Promise<{ updates: Uint8Array[]; whole: boolean }> {
		const settled = { updates: [], whole: true };
		if (!stamped) return { updates: [], whole: false };
		// The older page can have stopped after its doc file and before deck.md: the files can hold this copy, a part of it, or
		// the text it was typed on.
		const { doc } = await this.loadOpen(id, '');
		const now = docText(doc);
		const onNow = sumOf(now) === base;
		// Its last file can have come after this page opened the deck, in the slot this page writes next: it goes in here too.
		const files = encodeDoc(doc);
		if (now === text) return { updates: [files], whole: true };
		// Typed on a new, empty deck, whose copy kept that base after its first save: with every letter of the deck in it, it goes in.
		const onNew = base === sumOf('') && onlyAdds(now, text);
		if (!onNow && !onNew && sumOf(stamped.text) !== base) return settled;
		const [on, head] = onNow || onNew || (now !== stamped.text && onlyAdds(now, text)) ? [now, headOf(doc)] : [stamped.text, stamped.head];
		const u = playSteps(doc, head, [{ by: clientIdFor(`old:${id}:${r.from}:${r.sum}:${sumOf(on)}`), steps: stepsOf(on, text) }]);
		return u ? { updates: [files, u], whole: true } : { updates: [], whole: false };
	}
	/** Another page's steps as updates on `open`'s doc. `whole`: every one of them had a state to stand on. Played again,
	 *  steps change nothing: each letter keeps its id, and a step that only takes out is counted (`cutsId`). */
	private played(open: Open, steps: readonly Early[], files: DeckDoc | null): { updates: Uint8Array[]; whole: boolean } {
		const updates: Uint8Array[] = [];
		for (const { on, runs } of steps) {
			const at = 'head' in on ? on : files && open.seen.size ? behind(files, on.text, runs) : null;
			const u = at && playOn(open.doc, at, runs);
			if (u) updates.push(u);
		}
		return { updates, whole: updates.length === steps.length };
	}
	/** The deck's text once its files hold all of `early`'s steps; null while they lack some, undefined when nobody can tell.
	 *  `waits`: another page keeps something for the deck, so a state the files lack is in that. */
	async textWith(id: string, early: Early, waits = false): Promise<string | null | undefined> {
		// A file can be promoted or compacted away between the listing and its read: look again.
		const { doc } = await this.loadOpen(id, '').catch(() => this.loadOpen(id, ''));
		if ('text' in early.on) return partRuns(headOf(doc), early.runs).left.length ? null : docText(doc);
		const u = playOn(doc, early.on, early.runs);
		if (!u) return waits ? null : undefined;
		return applied(doc, u).delta ? null : docText(doc);
	}
	/** deck.md's text and the state it was written from; null when the stamp does not know it. */
	private async stamped(id: string): Promise<{ text: string; head: Uint8Array } | null> {
		const text = await this.readDeck(id);
		const head = text === null ? null : await this.readHead(id);
		if (text === null || !head) return null;
		const sha = await shaText(text);
		const at = [head, head.prev].find((h) => h?.sha256 === sha);
		return at ? { text, head: unb64(at.head) } : null;
	}
	/** The state `text` is of, for a page that shows it without the doc: null when deck.md is not `text` now. */
	async headAt(id: string, text: string): Promise<string | null> {
		const at = await this.stamped(id);
		return at?.text === text ? b64(at.head) : null;
	}
	/** The same from this page's doc, at once. `view`: the page shows `text` while its doc is ahead of that. */
	stateOf(id: string, text: string): State | null {
		const open = this.opened.get(id);
		const now = this.textOf(id);
		if (!open || now === null) return null;
		return { head: b64(headOf(open.doc)), ...(now === text ? {} : { view: stepsOf(now, text) }) };
	}
	/** What the vault holds for `id`, without this page's unsaved edits; null when deck.md trails the doc files. */
	private async vaultNow(id: string): Promise<VaultText | null> {
		const md = await this.readDeck(id);
		if (md === null) return null;
		const { doc } = await this.loadOpen(id, '');
		return docText(doc) === md ? { doc, text: md, texts: [...((await this.readHead(id))?.texts ?? []), sumOf(md)] } : null;
	}
	/** Two tabs that show one live session both save each line of it. When the vault has held this page's whole text since its
	 *  edits began, they are in there already, under the other tab's ids. */
	private async dropSaved(id: string, open: Open, typed: Waiting): Promise<void> {
		const vault = await this.vaultNow(id);
		if (vault && savedSince(vault.texts, typed)) this.takeIn(id, open, alreadySaved(vault, typed.update));
	}
	/** What this page typed and has not landed, or null. */
	private typed(open: Open): Waiting | null {
		return open.own.length > open.level ? { update: mergeUpdates(open.own.slice(open.level)), ...open.sent } : null;
	}
	/** The vault holds what this page took in: the records of closed pages go. */
	private async dropTaken(id: string): Promise<void> {
		for (const r of this.records?.others(id) ?? []) if (this.taken.get(id)?.get(r.key) === r.raw) await this.records?.taken(r).catch(() => {});
	}

	/** The decks other pages left something waiting for, or that the page `of` did. */
	recordDecks(of?: string): string[] {
		return this.records?.decks(of) ?? [];
	}
	/** What waits too long for a deck that is not here goes (typed-records `closed`, KEEP_MS). */
	async expireRecords(id: string): Promise<void> {
		for (const r of (await this.records?.closed(id).catch(() => [])) ?? []) this.records?.expire(r);
	}
	/** The other pages with something waiting. */
	recordPages(): Set<string> {
		return this.records?.pages() ?? new Set();
	}

	/** The deck's doc from its files. Each opening gets its own client id: the files may lack edits this page made, and one id
	 *  must never name two of them. */
	private async loadOpen(id: string, mine: string): Promise<Open> {
		const files = await this.vault.list(deckMetaDir(id), { recursive: true });
		const bases = files.filter((e) => /\/base-[0-9a-f]+\.yjs$/.test(e.path));
		const ups = files.filter((e) => /\.yjsu$/.test(e.path));
		const seen = new Map<string, Read>();
		const base = bases.length ? mergeUpdates(await Promise.all(bases.map((e) => bytesOf(this.vault, e.path)))) : null;
		for (const e of bases) seen.set(e.path, { revision: e.revision });
		const updates = [];
		for (const e of ups) {
			const bytes = await bytesOf(this.vault, e.path);
			updates.push({ name: e.path, bytes });
			seen.set(e.path, read(e, bytes));
		}
		const { doc, joined, pending } = loadDoc(pageClient(), base, updates);
		for (const name of pending) seen.delete(name); // a set-aside file is tried again on the next catch-up
		// This page's own file can be here before the doc is: the deck was deleted and brought back. What it holds is this
		// page's to write again with the rest, or the next save would write over it.
		const own = updates.filter((u) => u.name === mine && !pending.includes(mine)).map((u) => u.bytes);
		seen.delete(mine);
		// No base and no text: strays of a deleted deck, not a deck. (An older deck can lack a base: its updates hold its text.)
		if (!bases.length && docText(doc) === '') return { ...this.nothing(), promotedAt: this.now() };
		own.push(...partLines(doc, joined)); // two pages' files can run two lines together
		return { doc, seen, own, kept: 0, level: 0, behind: own.length > 0, base: docText(doc), sent: { from: '', sum: '' }, ready: false, promotedAt: this.now(), since: own.length ? this.now() : null, timer: null };
	}

	/** Files this doc was built from are gone, merged into others: build it again from what is there. False, and nothing
	 *  changed, when that lacks something this doc has. */
	private async reread(id: string, open: Open, mine: string): Promise<boolean> {
		const re = await this.loadOpen(id, mine);
		for (const u of open.own) yApply(re.doc, u);
		if (hasPending(re.doc) || !covers(re.doc, open.doc)) return false;
		const have = open.own.length ? clocksOf(mergeUpdates(open.own)) : new Map<number, number>();
		if (re.own.some((u) => [...clocksOf(u)].some(([c, n]) => (have.get(c) ?? 0) < n))) {
			open.own.unshift(...re.own);
			open.kept = open.level = 0;
			open.behind = true;
		}
		open.doc = re.doc;
		open.seen = re.seen;
		this.taken.delete(id);
		return true;
	}

	/** A doc opened again takes back what this page still has waiting for the deck. */
	private async takeBack(id: string, open: Open): Promise<void> {
		const whole = open.seen.size ? false : (await this.readDeck(id)) === null;
		const was = this.waiting.get(id);
		this.waiting.delete(id);
		if (!was) return;
		const mineAll = was.own.length ? mergeUpdates(was.own) : null;
		// Its files went, or are another history's: an edit alone is nothing without its own, so the text it was typed on goes
		// in as text, all of it where nothing of the deck is left.
		if (whole) this.edit(id, { base: was.text, next: was.text }, true);
		else if (!open.seen.size || (mineAll && !fits(open.doc, mineAll))) this.edit(id, { base: was.base, next: was.text }, true);
		else
			for (const u of was.own) {
				yApply(open.doc, u);
				this.hold(id, open, u);
			}
	}

	private async stamp(id: string, md: string, open: Open): Promise<void> {
		const head: Head = { sha256: await shaText(md), head: b64(headOf(open.doc)) };
		await this.vault.write(headPath(id), JSON.stringify(head));
	}

	/** Open `id`'s doc, reconciled with deck.md: a stale deck.md is rewritten, an outside edit is adopted. */
	private open(id: string): Promise<Open> {
		let p = this.docs.get(id);
		if (!p) {
			p = (async () => {
				const mine = this.pendingPath(id, await this.me());
				const open = await this.loadOpen(id, mine);
				await this.takeBack(id, open);
				this.opened.set(id, open);
				await this.reconcile(id, open, mine);
				open.ready = true;
				return open;
			})();
			p.catch(() => this.forget(id));
			this.docs.set(id, p);
		}
		return p;
	}

	private async reconcile(id: string, open: Open, mine: string): Promise<void> {
		const md = await this.readDeck(id);
		const cur = docText(open.doc);
		if (md === null) return;
		if (!open.seen.size && cur === '') {
			// No doc files yet, or they went: the first version is named by deck.md's text, so every tab makes the same one.
			await this.writeFirst(id, md, md);
			const first = await this.loadOpen(id, mine);
			open.doc = first.doc;
			open.seen = first.seen;
			open.base = md;
			return this.stamp(id, md, open);
		}
		const head = await this.readHead(id);
		// Level and unstamped: stamp it before anything is typed on it. A page that then stops between its edit and its own
		// stamp would leave a deck.md that reads as an outside edit, and the edit would be taken out again.
		if (md === cur) return head ? undefined : this.stamp(id, md, open);
		const mdSha = await shaText(md);
		// deck.md trails the doc (Feybon wrote it, or was about to replace it): the next write brings it level.
		if (cur !== '' && (head?.sha256 === mdSha || head?.prev?.sha256 === mdSha)) return;
		// An edit made outside Feybon (or a deck whose doc files are new or were lost): adopt deck.md on a fork at the
		// stamp's state, as a client named by the text, so two tabs adopting it create the same items.
		// Keyed by the base AND the text: two devices adopting one text from different bases must not share item ids (the
		// inversion review's finding 3).
		// Emptied, with a stop before deck.md: that is the text of `prev`, and nothing was changed outside.
		const on = head?.sha256 !== mdSha && head?.prev?.sha256 === mdSha ? head.prev : head;
		const adopted = on ? adoptOutside(open.doc, unb64(on.head), md, `${id}:${await shaText(on.head)}:${mdSha}`) : null;
		const res = adopted ?? localSave(open.doc, cur, md);
		if (res.delta) {
			this.hold(id, open, res.delta);
			await this.writeOwn(open, mine);
		}
	}

	private async readHead(id: string): Promise<Head | null> {
		try {
			const h = JSON.parse(await (await this.vault.read(headPath(id))).text()) as Head;
			if (typeof h?.sha256 !== 'string' || typeof h.head !== 'string') return null;
			const p = h.prev;
			const texts = Array.isArray(h.texts) ? h.texts.filter((t) => typeof t === 'string') : [];
			return { sha256: h.sha256, head: h.head, ...(texts.length ? { texts } : {}), ...(p && typeof p.sha256 === 'string' && typeof p.head === 'string' ? { prev: { sha256: p.sha256, head: p.head } } : {}) };
		} catch {
			return null;
		}
	}

	/** An edit of this tab's, in its doc already: it waits here until the vault holds it. */
	private hold(id: string, open: Open, delta: Uint8Array): void {
		this.put(id, open, delta);
		this.record(id, open);
	}
	/** As `hold`, for a caller that writes the record itself, once, before anything else can run. */
	private put(id: string, open: Open, delta: Uint8Array): void {
		open.own.push(delta);
		open.behind = true;
		open.since ??= this.now();
		this.armPromote(id, open);
	}
	private record(id: string, open: Open): void {
		const rest = open.own.slice(open.level);
		if (rest.length) open.sent = { from: sumOf(open.base), sum: sumOf(docText(open.doc)) };
		const kept = this.records?.keep(id, rest.length ? { update: mergeUpdates(rest), ...open.sent } : null);
		if (!kept || !open.took?.size) return; // no room: the entry it was typed into stays
		this.records?.early.took(id, open.took, (e) => this.went.get(e) === 'steps');
		open.took = undefined;
	}

	/** Write this tab's waiting edits to its pending file. */
	private async writeOwn(open: Open, mine: string): Promise<void> {
		const n = open.own.length;
		if (open.kept === n) return;
		await this.vault.write(mine, mergeUpdates(open.own));
		open.kept = n;
	}

	/**
	 * Bring the vault level with this tab's doc: the waiting edits, then the stamp, then deck.md. All three are of ONE
	 * moment, taken before the first write: an edit made while a write is out goes with the next landing. A stamp or a
	 * deck.md naming text that no doc file holds would lose it, or double it, if the page closed there (#4617).
	 */
	private async landLocked(id: string, open: Open, mine: string): Promise<string> {
		const at = { text: docText(open.doc), head: headOf(open.doc) };
		if (!open.seen.size && !open.own.length) return at.text; // no deck here: an empty one must not be written
		const n = open.own.length;
		await this.writeOwn(open, mine);
		await this.writeReadable(id, at);
		open.level = n;
		open.behind = open.own.length > n;
		open.base = at.text;
		this.record(id, open);
		await this.dropTaken(id);
		return at.text;
	}

	/** Promote `id`'s pending edits PROMOTE_MS after the oldest was saved (S6c): no later save or sync cycle is needed for
	 *  an edit to become an update file. A failed promotion leaves the edits in `own` and the pending file; the next save
	 *  or sync cycle (`promoteDue`) tries again. */
	private armPromote(id: string, open: Open): void {
		if (open.timer !== null || open.since === null) return;
		const wait = Math.max(0, open.since + PROMOTE_MS - this.now());
		open.timer = this.timers.setTimeout(() => {
			open.timer = null;
			if (this.opened.get(id) !== open) return; // the deck was removed or reopened since
			if (this.hidden()) return; // promoted when the page is shown again (above)
			this.promoting++;
			void this.me()
				.then((me) =>
					this.withDeckLock(id, async () => {
						await this.promoteOpen(id, open, me);
					}),
				)
				.catch(() => {})
				.finally(() => this.promoting--);
		}, wait);
	}

	/** Take an edit: into this tab's doc and its record now, in one go, or, while the doc is not open yet, behind the edits
	 *  already waiting for it (`first`: ahead of them, for one typed before this page). Nothing is written to the vault
	 *  (`land` does). True when it is in the doc. */
	edit(id: string, e: Edit, first = false): boolean {
		this.typedIn.add(id);
		const open = this.opened.get(id);
		if (!open?.ready || (!open.seen.size && !open.own.length) || this.early.has(id)) {
			this.wait(id, [e], first);
			return false;
		}
		this.early.set(id, [e]);
		this.takeEarly(id, open);
		return !this.early.has(id);
	}
	/** Edits no doc can take now: they wait here, and in this page's record. */
	private wait(id: string, edits: readonly Edit[], first = false): void {
		const typed = this.records?.early;
		// A save of the very text this page opened stands on what that text is made of, not on a deck of its own.
		const now = edits.map((e) => ({ ...e, early: e.early ?? typed?.note(id, e.base, e.next) ?? typed?.originOf(id, e.next) ?? typed?.made(id, e.next) }));
		const early = this.early.get(id) ?? [];
		this.early.set(id, first ? [...now, ...early] : [...early, ...now]);
	}
	/** Every edit that waited for the doc goes in, oldest first: a later one is typed over the earlier one's text. */
	private takeEarly(id: string, open: Open, landing = false): void {
		const early = this.early.get(id) ?? [];
		if (!early.length) return;
		const n = open.own.length;
		this.early.delete(id);
		const took = new Set<Early>();
		for (const [i, e] of early.entries()) {
			const how = e.early && this.takeSteps(id, open, e.early, took, landing);
			if (how === 'later') {
				this.early.set(id, early.slice(i));
				break;
			}
			if (e.early) took.add(e.early);
			if (how === 'steps') continue;
			const { delta } = localSave(open.doc, e.base, e.next);
			if (delta) this.put(id, open, delta);
		}
		open.took = new Set([...(open.took ?? []), ...took]);
		if (landing && open.own.length > n) this.once(id, open, mergeUpdates(open.own.slice(n)));
		this.record(id, open);
	}
	/** Put an early record's steps into the doc, all at once, as any other page would. `text`: no state to put them on, so each
	 *  edit is merged as text. `later`: a landing has to find that state first. */
	private takeSteps(id: string, open: Open, early: Early, took: Set<Early>, landing: boolean): 'steps' | 'text' | 'later' {
		const was = this.went.get(early);
		if (took.has(early)) return was ?? 'text';
		if (was === 'text') return was;
		// Only a landing makes a deck's first version.
		if ('text' in early.on && !landing) return 'later';
		const at = 'head' in early.on ? early.on : behind(open.doc, early.on.text, early.runs);
		const u = playOn(open.doc, at, early.runs);
		if (!u) {
			// The state can be in what a closed page typed: a landing takes that in first.
			if (!landing && 'head' in early.on) return 'later';
			this.went.set(early, was ?? 'text');
			return was ?? 'text';
		}
		this.went.set(early, 'steps');
		early.on = at; // named from here on: what is typed next stands on it
		for (const delta of appliedApart(open.doc, u)) this.put(id, open, delta);
		return 'steps';
	}
	/**
	 * The deck's text after another tab or device saved it, for this tab to show. With the doc open here, the change goes into
	 * the doc first: a line shown that the doc lacks could not be deleted. Null when the deck is gone. Outside the deck's
	 * lock, which a paused tab may hold for good, so a file that is promoted or compacted away meanwhile means: look again.
	 */
	async hear(id: string): Promise<string | null> {
		const me = await this.me();
		for (let tries = 1; ; tries++) {
			const md = await this.readDeck(id);
			const open = this.opened.get(id);
			if (md === null || !open?.ready || (!open.seen.size && !open.own.length)) return md;
			try {
				const now = await this.hearFiles(id, open, this.pendingPath(id, me), md);
				if (now !== 'again') return now.text;
			} catch (err) {
				if (tries >= 3) throw err;
			}
		}
	}
	/** One look of `hear`, with `md` in deck.md. `again`: the doc was closed meanwhile. */
	private async hearFiles(id: string, open: Open, mine: string, md: string): Promise<{ text: string | null } | 'again'> {
		const { files, fresh, bytes } = await this.unread(id, open, mine);
		const all = bytes.length ? mergeUpdates(bytes) : null;
		const known = await this.readHead(id);
		const sha = await shaText(md);
		if (this.opened.get(id) !== open) return 'again';
		// An edit made outside Feybon is in deck.md alone: a landing takes it in, under the lock, where it looks again. So does one
		// for a deck on a new history. A change that does not fit this doc (a missing file) waits for the next landing.
		if (known && ![known.sha256, known.prev?.sha256].includes(sha)) return { text: await this.land(id) };
		const typed = this.typed(open);
		if (gone(open, files, mine) || rewritten(open, fresh, bytes)) {
			if (!(await this.reread(id, open, mine))) return { text: await this.land(id) };
			rebase(open);
		} else if (all && fits(open.doc, all)) {
			const had = joinedIn(open.doc);
			yApply(open.doc, all); // as one: two files can each need the other (#4696)
			markRead(open, fresh, bytes);
			this.heard(id, open, had);
			if (typed) this.once(id, open, typed.update);
		}
		return { text: this.textOf(id) };
	}
	/** The text of `id`'s doc in this tab, everything typed included; null while it is not open or an edit waits for it. */
	textOf(id: string): string | null {
		const open = this.opened.get(id);
		return open?.ready && !this.early.has(id) && (open.seen.size || open.own.length) ? docText(open.doc) : null;
	}
	/** Whether this tab holds an edit of `id` that deck.md lacks. */
	hasWaiting(id: string): boolean {
		const open = this.opened.get(id);
		return this.waiting.has(id) || this.early.has(id) || !!open?.behind;
	}

	/** Save `next` for deck `id`. `base` is the text this tab last had for the deck. */
	async save(id: string, base: string, next: string): Promise<DeckWrite> {
		this.edit(id, { base, next });
		return { merged: (await this.land(id)) ?? next };
	}

	/**
	 * Bring the vault level with everything typed for deck `id` (`edit`). Resolves to the text deck.md holds then, or
	 * null when there is no such deck and nothing typed for it. Throws what
	 * the vault throws (a full disk is a `QuotaExceededError`): an edit that is in the doc by then waits there, and the next
	 * landing carries it.
	 */
	async land(id: string): Promise<string | null> {
		// Identity first, outside the deck lock: taking a slot adopts its leftovers under deck locks.
		const me = await this.me();
		return this.withDeckLock(id, async () => {
			let open = await this.open(id);
			const mine = this.pendingPath(id, me);
			if (open.seen.size && !(await this.hasFiles(id))) {
				// Another tab or device deleted the deck while it was open here, and the person typed on (S6c).
				if (!open.behind && !this.early.has(id)) return null;
				const whole = (await this.readDeck(id)) === null;
				const text = docText(open.doc);
				const base = whole ? text : open.base;
				this.forget(id);
				this.waiting.delete(id);
				this.edit(id, { base, next: text }, true);
				open = await this.open(id);
			}
			const typed = this.typed(open);
			await this.catchUp(id, open, mine);
			// Typed on words an open page shows and could not save: their letters first, or what was typed goes in as a text of its own.
			if (this.early.get(id)?.some(({ early: e }) => e && 'head' in e.on && textAt(open.doc, unb64(e.on.head)) === null)) await this.takeRecords(id, open, 'docs');
			const md = await this.readDeck(id);
			const head = md === null ? null : await this.readHead(id);
			// Another program wrote deck.md while the deck was open here: its change goes in before this page writes the file.
			if (md !== null && head && ![head.sha256, head.prev?.sha256].includes(await shaText(md))) await this.reconcile(id, open, mine);
			if (typed && md !== null && savedSince([...(head?.texts ?? []), sumOf(md)], typed)) await this.dropSaved(id, open, typed);
			else if (typed) this.once(id, open, typed.update);
			if (!open.seen.size && !open.own.length && !this.early.has(id) && md === null) await this.fromRecords(id, open, mine);
			// From here to `takeEarly` nothing is waited for unless a first version is made: an edit typed in between would go in without it.
			const early = this.early.get(id)?.[0];
			// The text the record stands on, which can be older than the one this page opened: closed pages' words are in that.
			const on = early?.early?.on;
			const first = on && 'text' in on ? on.text : early?.base || early?.next;
			if (first !== undefined && !open.seen.size && !open.own.length && docText(open.doc) === '') {
				// A new deck: its first version is the text this tab opened, and the edit goes on top, so another tab or device
				// that opened the same text makes the same first version (#4660). So is a deck whose files are gone (another
				// device deleted it while this tab had it open, S6c): with no history to merge against, a three-way merge from
				// `base` would keep only the lines typed since, so the whole text the person sees is saved.
				await this.startOn(id, open, mine, first);
				await this.takeRecords(id, open);
			}
			this.takeEarly(id, open, true);
			if (!open.seen.size && !open.own.length) return null; // no such deck, and nothing typed: write nothing
			const text = await this.landLocked(id, open, mine);
			if (!this.hidden() && this.isDue(open)) await this.promoteLocked(id, open, me.device, mine);
			return text;
		});
	}

	/**
	 * Write deck.md and its stamp. The stamp goes FIRST, naming the deck.md it replaces as `prev`, so a tab
	 * that stops at any point leaves a deck.md the stamp knows: the old one (`prev`) or the new one. Written the other way,
	 * a stop between the two left a new deck.md under an old stamp, which a later open read as an edit made outside
	 * Feybon and adopted again, doubling its last lines (S6c's close property test, seed 29).
	 */
	private async writeReadable(id: string, { text, head: state }: { text: string; head: Uint8Array }): Promise<void> {
		const sha = await shaText(text);
		const md = await this.readDeck(id);
		let prev: Head['prev'];
		const was = md === null ? null : await this.readHead(id);
		let texts = was?.texts ?? [];
		if (md !== null && md !== text) {
			const mdSha = await shaText(md);
			texts = [...texts, sumOf(md)].slice(-TEXTS_KEPT);
			if (was?.sha256 === mdSha) prev = { sha256: was.sha256, head: was.head };
			else if (was?.prev?.sha256 === mdSha) prev = was.prev;
		}
		const head: Head = { sha256: sha, head: b64(state), ...(prev ? { prev } : {}), ...(texts.length ? { texts } : {}) };
		await this.vault.write(headPath(id), JSON.stringify(head));
		if (md !== text) await this.vault.write(deckPath(id), text);
	}

	/** Promote outside a landing, under the deck's lock. `open` is checked again there: a remove that held the lock meanwhile
	 *  forgot this doc, and promoting its edits now would write an update file into a deleted deck, which sync would send back
	 *  as a deck with no base. The files are read first: the deck may have a new history, where these edits fit nowhere. */
	private async promoteOpen(id: string, open: Open, me: Me): Promise<void> {
		if (this.opened.get(id) !== open || !open.own.length) return;
		const mine = this.pendingPath(id, me);
		const typed = this.typed(open);
		await this.catchUp(id, open, mine);
		if (typed) this.once(id, open, typed.update); // as a landing does
		if (open.behind) await this.landLocked(id, open, mine);
		if (open.own.length) await this.promoteLocked(id, open, me.device, mine);
	}

	/** Turn this tab's pending edits into one update file (`<device>-<seq>`, seq under the vault's lock). */
	private async promoteLocked(id: string, open: Open, device: string, mine: string): Promise<void> {
		const path = `${deckMetaDir(id)}/updates/${device}-${seqName(await this.vault.nextSeq())}.yjsu`;
		const n = open.own.length;
		const e = await this.vault.write(path, mergeUpdates(open.own));
		open.seen.set(path, { revision: e.revision });
		// An edit made while the file was written is not in it: it waits on.
		open.own = open.own.slice(n);
		open.kept = 0;
		open.level = Math.max(0, open.level - n);
		open.promotedAt = this.now();
		open.since = open.own.length ? this.now() : null;
		if (open.timer !== null) this.timers.clearTimeout(open.timer);
		open.timer = null;
		if (open.own.length) {
			await this.writeOwn(open, mine);
			this.armPromote(id, open);
		} else await this.vault.remove(mine, { trash: false }).catch(notFound);
		this.record(id, open);
	}

	/** The oldest edit in `own` has waited PROMOTE_MS (the timer was late: a frozen tab, a busy lock). */
	private isDue(open: Open): boolean {
		return open.own.length > 0 && open.since !== null && this.now() - open.since >= PROMOTE_MS;
	}

	/** Promote every open deck's pending edits now: when the tab is shown again (deck-shelf-io `promoteOnReturn`, never
	 *  as it hides since #4314), when the tab that syncs flushes (S6c), and in tests. A no-op while this page is hidden,
	 *  even when the tab that syncs runs it on another tab's beat. */
	async promoteAll(): Promise<void> {
		if (this.hidden()) return; // whoever asks: a hidden page starts no promotion (#4314)
		const me = await this.me();
		for (const [id, p] of this.docs) {
			const open = await p.catch(() => null);
			if (open?.own.length) await this.withDeckLock(id, () => this.promoteOpen(id, open, me));
		}
	}

	/**
	 * Write a deck as it is moved in: its first version (`first`: the text it started from, when that is known), deck.md
	 * and the stamp. Returns the text read back from the vault.
	 */
	async moveIn(id: string, text: string, first = text): Promise<string | null> {
		const mine = this.pendingPath(id, await this.me());
		return this.withDeckLock(id, async () => {
			const files = await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => []);
			// Any doc file means the deck has history: bring it level with an ordinary save, never a second genesis, which
			// would double the text (the red team's finding 5).
			if (!files.some((e) => DOC_RE.test(e.path))) {
				await this.writeFirst(id, first, text);
				this.forget(id);
				await this.landLocked(id, await this.open(id), mine);
			} else {
				// A rerun after a move that died: the base is there; bring the doc to the text through an ordinary save.
				const open = await this.open(id);
				const cur = docText(open.doc);
				const { delta } = localSave(open.doc, cur, text);
				if (delta) this.hold(id, open, delta);
				await this.landLocked(id, open, mine);
			}
			return this.readDeck(id);
		});
	}

	/** A deck's first base (deck-doc `firstVersion`), named by its content like every base. */
	private async writeFirst(id: string, first: string, text: string): Promise<void> {
		const bytes = firstVersion(id, { text: first, sha: await shaText(first) }, { text, sha: await shaText(text) });
		await this.vault.write(`${deckMetaDir(id)}/base-${await sha256(bytes)}.yjs`, bytes);
	}

	/**
	 * The deck's full text for the move-back: the doc after catching up on every file, every tab's pending file
	 * included, under the deck lock. deck.md may trail the doc (a write cut off between the pending file and deck.md),
	 * so it is never the source here (the inversion review's finding 6). Null when the deck has no doc files.
	 */
	async fullText(id: string): Promise<string | null> {
		const mine = this.pendingPath(id, await this.me());
		return this.withDeckLock(id, async () => {
			const files = await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => []);
			if (!files.some((e) => DOC_RE.test(e.path))) return this.readDeck(id);
			const open = await this.open(id);
			await this.catchUp(id, open, mine);
			return docText(open.doc);
		});
	}

	/** Under the deck's lock: put into the vault what this page and closed ones typed and could not save. */
	private async landAll(id: string, mine: string): Promise<void> {
		if (!(await this.hasFiles(id))) return;
		const open = await this.open(id);
		await this.catchUp(id, open, mine, true);
		await this.landLocked(id, open, mine);
	}

	/** Remove a deck's files: deck.md and everything under its `.feybon/decks/<id>/`. They go to the vault's Trash for 7
	 *  days (lib/vault/README.md §The Trash), unless `trash: false` (the move back to localStorage, which keeps a copy).
	 *  `unless` is asked once the deck's lock is held, when no other tab can be moving its files: true leaves them. `gone`
	 *  runs once the files are gone, the lock still held, so no tab can restore them before it. */
	async remove(id: string, { unless, gone, ...options }: { trash?: boolean; elsewhere?: boolean; unless?: () => boolean; gone?: () => void } = {}): Promise<void> {
		const mine = this.pendingPath(id, await this.me());
		return this.withDeckLock(id, async () => {
			if (unless?.()) return;
			const behind = this.opened.get(id)?.behind;
			this.typedIn.delete(id);
			// What pages typed and could not save goes to the Trash with the deck. A disk that is full must not keep the deck.
			const theirs = this.records?.others(id) ?? [];
			if (options.trash !== false && theirs.length) await this.landAll(id, mine).catch(() => {});
			await this.vault.remove(deckPath(id), options).catch(notFound);
			for (const e of await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => [])) await this.vault.remove(e.path, options).catch(notFound);
			// An open review of an outside edit goes with the deck, erased: a deck made again with this id must not inherit
			// it, and a restored deck asks its question afresh.
			await this.vault.remove(reviewPath(id), { trash: false }).catch(notFound);
			// Only now: a remove the vault refuses leaves the deck whole in Deleted, with what was typed in it and not saved.
			const early = this.early.get(id) ?? [];
			// What this page had waiting, or typed since: `landAll` can have put it in files that are gone now.
			const open = this.opened.get(id);
			const typed = options.elsewhere && open?.ready && (behind || this.typedIn.has(id)) ? open : undefined;
			this.forget(id, true);
			this.records?.clear(id, theirs);
			// Deleted on another device while text typed here waits: the whole text starts the deck again with the next landing.
			const again = [...(typed ? [{ base: docText(typed.doc), next: docText(typed.doc) }] : []), ...early.map(({ base, next }) => ({ base, next }))];
			if (options.elsewhere && again.length) this.wait(id, again);
			gone?.();
		});
	}

	/** Send a deck's doc files to the vault's Trash and forget its doc, leaving deck.md where it is: the next save writes the
	 *  deck's text as a new base. For an Undo whose restore stopped partway (deck-shelf-io `bringBackDeck`). deck.md stays
	 *  live throughout, so no other tab ever reads the listed deck as deleted. */
	async dropHistory(id: string): Promise<void> {
		return this.withDeckLock(id, async () => {
			// What is typed here and not in deck.md yet goes across as text. Other pages' records stay: they are not for this
			// history, and what is left of the old one must not be written out as the deck's text.
			const open = this.opened.get(id);
			const typed = open?.ready && open.behind ? { base: open.base, next: docText(open.doc) } : null;
			const early = this.early.get(id) ?? [];
			this.early.delete(id);
			if (typed || early.length) this.wait(id, [...(typed ? [typed] : []), ...early]); // recorded before its older record goes
			this.forget(id, true, true);
			// The base first and the stamp last: stopped halfway, the rest is strays, never a deck whose deck.md lacks its stamp.
			const files = (await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => [])).map((e) => e.path);
			const rank = (p: string) => (BASE_RE.test(p) ? 0 : p === headPath(id) ? 2 : 1);
			for (const p of files.sort((a, b) => rank(a) - rank(b))) await this.vault.remove(p).catch(notFound);
		});
	}

	/**
	 * Bring a deleted deck back from the vault's Trash (lib/vault/README.md §The Trash): deck.md FIRST, so a deck made
	 * again at this id refuses the whole restore (`exists`) before any old doc file lands in its folder, then every doc
	 * file its delete put in the Trash (bookkeeping removes erase, so nothing else under the folder has a `purgeAt`). The
	 * shelf hears it as it hears a deck sync brought (`emitSynced`), so the deck gets its index entry back.
	 */
	restore(id: string): Promise<void> {
		return this.withDeckLock(id, async () => {
			// Deleted, made again and deleted again, it has files of both in the Trash. A delete takes deck.md first, so what
			// went before this deck.md is of the earlier one: together they would double the text.
			const md = (await this.vault.list(DECKS_DIR, { tombstones: true })).find((e) => e.path === deckPath(id));
			const files = await this.vault.list(deckMetaDir(id), { recursive: true, tombstones: true });
			await this.vault.restore(deckPath(id));
			// Live files with no deck.md: a page began the deck again and stopped before it wrote one. Its text still waits there.
			for (const e of files) if (e.purgeAt === undefined) await this.vault.remove(e.path).catch(notFound);
			for (const e of files) if (e.purgeAt !== undefined && e.purgeAt >= (md?.purgeAt ?? 0)) await this.vault.restore(e.path);
			this.forget(id);
			this.emitSynced(id, 'write');
		});
	}

	/** Every file of a deleted deck still in the vault's Trash: what "Delete now" purges. */
	async trashed(id: string): Promise<string[]> {
		const all = await this.vault.list('', { recursive: true, tombstones: true });
		return all.filter((e) => e.purgeAt !== undefined && (e.path === deckPath(id) || e.path.startsWith(`${deckMetaDir(id)}/`))).map((e) => e.path);
	}

	/** Hear deck.md changes another tab made, and those sync made in this tab (`syncRefresh`, `syncAdopt`, `syncRemove`). */
	watch(fn: (id: string, change: Change) => void): () => void {
		const own = (id: string, c: Change) => fn(id, c);
		this.synced.add(own);
		const off = this.vault.watch((changes) => {
			for (const c of changes) {
				if (c.origin !== 'remote') continue;
				const m = /^Decks\/(.+)\.md$/.exec(c.path);
				if (m) fn(m[1], c);
			}
		});
		return () => {
			this.synced.delete(own);
			off();
		};
	}

	// ── Sync (slice 6; lib/drive-sync/engine.ts `DeckHooks`) ──────────────────────────────────────────────────

	private readonly synced = new Set<(id: string, change: Change) => void>();
	private emitSynced(id: string, op: Change['op']) {
		const c: Change = { op, path: deckPath(id), origin: 'remote' };
		for (const fn of this.synced) fn(id, c);
	}

	/** Sync pulled doc files for `id`: apply them and rewrite deck.md from the merged doc. A deck new here is opened from
	 *  its files; its deck.md is written from them, never adopted, so its text is not doubled. */
	async syncRefresh(id: string): Promise<void> {
		const mine = this.pendingPath(id, await this.me());
		await this.withDeckLock(id, async () => {
			const files = await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => []);
			if (!files.some((e) => DOC_RE.test(e.path))) return;
			let open = await this.docs.get(id)?.catch(() => null);
			if (!open) {
				// Not open in this tab: load from the files without reconciling, so a deck.md that trails them is rewritten
				// rather than read as an outside edit.
				open = await this.loadOpen(id, mine);
				await this.takeBack(id, open);
				if (!(await this.readHead(id)) && (await this.readDeck(id)) === open.base) await this.stamp(id, open.base, open);
				this.docs.set(id, Promise.resolve(open));
				open.ready = true;
				this.opened.set(id, open);
				await this.takeRecords(id, open);
			} else await this.catchUp(id, open, mine);
			// What was typed before the doc opened, or on files that are gone. Not into strays of a deck with no base: a landing starts it.
			if (open.seen.size || open.own.length) this.takeEarly(id, open, true);
			const before = await this.readDeck(id);
			await this.landLocked(id, open, mine);
			if (before !== docText(open.doc)) this.emitSynced(id, 'write');
		});
	}

	/** Sync found deck.md edited outside Feybon: adopt each outside revision in order, on forks chained from `head`
	 *  (§6.4, a chained base), each keyed by its Drive revision, so every device that adopts them makes the same items. */
	async syncAdopt(id: string, steps: readonly { text: string; key: string }[], head: string | null): Promise<void> {
		if (!steps.length) return;
		const me = await this.me();
		await this.withDeckLock(id, async () => {
			const open = await this.open(id);
			const mine = this.pendingPath(id, me);
			await this.catchUp(id, open, mine);
			const before = docText(open.doc);
			const norm = steps.map((s) => ({ text: normalizeSourceText(s.text), key: s.key }));
			const adopted = head ? adoptChain(open.doc, unb64(head), norm) : null;
			// No stamp to fork at: a three-way merge from the doc's text to the newest revision, which keeps local edits but
			// is not idempotent across devices (lib/drive-sync/README.md, Known gaps).
			const res = adopted ?? localSave(open.doc, docText(open.doc), norm[norm.length - 1].text);
			if (res.delta) this.hold(id, open, res.delta);
			await this.landLocked(id, open, mine);
			await this.claimReview(id, before, docText(open.doc), norm[norm.length - 1].key, me.device);
			this.emitSynced(id, 'write');
		});
	}

	/**
	 * The per-slide review of what the outside edit changed (§6.4, §7; outside-review.ts), as a synced record: the first
	 * device to adopt an edit writes it and is the one that shows it. A device that finds the record for the same edit
	 * already here (another device's, pulled first) leaves it, so only that device asks. A later edit replaces an earlier
	 * one, keeping the first one's Feybon side, so the review still offers the text from before any outside edit.
	 */
	private async claimReview(id: string, before: string, after: string, key: string, device: string): Promise<void> {
		if (before === after) return;
		const path = reviewPath(id);
		let prev: ReviewRecord | null = null;
		try {
			prev = parseReview(await (await this.vault.read(path)).text(), id);
		} catch {
			prev = null;
		}
		if (prev?.key === key) return;
		const rec: ReviewRecord = { v: 1, deck: id, key, before: prev?.before ?? before, after, by: prev?.by ?? device, at: this.now() };
		await this.vault.write(path, JSON.stringify(rec)).catch(() => {});
	}

	/** The open review of an outside edit to `id`, or null. */
	async review(id: string): Promise<ReviewRecord | null> {
		try {
			return parseReview(await (await this.vault.read(reviewPath(id))).text(), id);
		} catch {
			return null;
		}
	}

	/** The review was answered (applied or dismissed): its record goes, here and, through sync, from Drive. Which record it was
	 *  is noted first, on this device only (`syncReviewAnswered`); a note that cannot be written never blocks the answer. Under
	 *  the deck's lock, so an outside edit adopted meanwhile (`claimReview`) never has its own record removed unasked. */
	closeReview(id: string): Promise<void> {
		return this.withDeckLock(id, async () => {
			try {
				await this.vault.write(answeredPath(id), JSON.stringify({ v: 1, sha256: await sha256(await bytesOf(this.vault, reviewPath(id))) }));
			} catch {
				// No record, or no room: the answer still counts.
			}
			await this.vault.remove(reviewPath(id), { trash: false }).catch(notFound);
		});
	}

	/** Was exactly this review record answered here? One another device has added a later edit to has other bytes, and was not. */
	async syncReviewAnswered(id: string, sha: string): Promise<boolean> {
		try {
			return (JSON.parse(await (await this.vault.read(answeredPath(id))).text()) as { sha256?: string }).sha256 === sha;
		} catch {
			return false;
		}
	}

	/** Sync heard another device delete the deck. */
	async syncRemove(id: string): Promise<void> {
		await this.remove(id, { elsewhere: true });
		this.emitSynced(id, 'remove');
	}

	/** This device's stamp for `id` as stored (the text sync uploads as `heads/<device>.json`), or null. */
	async syncHead(id: string): Promise<string | null> {
		try {
			return await (await this.vault.read(headPath(id))).text();
		} catch {
			return null;
		}
	}

	/** Promote every open deck whose oldest pending edit has waited PROMOTE_MS, so its edits can sync: the backstop for
	 *  a promotion timer that did not fire (a tab the browser froze). */
	async promoteDue(): Promise<void> {
		if (this.hidden()) return;
		const me = await this.me();
		// The tab that syncs also adopts what a closed tab left, at most once a minute (above).
		if (this.now() - this.orphansAt >= 60_000) {
			this.orphansAt = this.now();
			await this.adoptLeftovers(me.device, null).catch(() => {});
		}
		for (const [id, p] of this.docs) {
			const open = await p.catch(() => null);
			if (open && this.isDue(open)) {
				await this.withDeckLock(id, () => this.promoteOpen(id, open, me));
			}
		}
	}

	/**
	 * What this tab holds that is not in an update file yet (S6c, "Saved to Drive at"): the time the oldest such edit was
	 * saved (null when none), and this tab's own pending files. Sync takes this BEFORE it reads the journal, so every
	 * edit saved before `since` is in an update file it is about to send. A pending file not in `paths` is another tab's,
	 * whose age this tab cannot know.
	 */
	unsaved(): { since: number | null; paths: string[] } {
		let since: number | null = null;
		const paths: string[] = [];
		const me = this.known;
		for (const [deck, open] of this.opened) {
			if (open.since === null || !me) continue;
			since = since === null ? open.since : Math.min(since, open.since);
			paths.push(this.pendingPath(deck, me));
		}
		return { since, paths };
	}

	/**
	 * Compact `id` (§6.4, Compaction and files): every base and update file this device holds becomes one base named by
	 * its content. The base is read back and checked before any file it holds is removed; an update that would sit
	 * pending is left out and kept. Pending files (one tab's edits since its last update file) are never touched.
	 * Returns whether any file went. The sync engine calls it under the deck's Drive lease.
	 */
	async syncCompact(id: string): Promise<boolean> {
		return this.withDeckLock(id, async () => {
			const files = await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => []);
			const bases = files.filter((e) => BASE_RE.test(e.path));
			const ups = files.filter((e) => UPDATE_RE.test(e.path));
			if (!ups.length && bases.length < 2) return false;
			const baseBytes = await Promise.all(bases.map((e) => bytesOf(this.vault, e.path)));
			const updates = await Promise.all(ups.map(async (e) => ({ name: e.path, bytes: await bytesOf(this.vault, e.path) })));
			// Strays of a deleted deck: as a base they would be an empty deck.
			if (!bases.length && !(await this.hasFiles(id))) return false;
			const out = compactDoc(baseBytes, updates);
			if (!out) return false;
			const { base, absorbed } = out;
			const sha = await sha256(base);
			const path = `${deckMetaDir(id)}/base-${sha}.yjs`;
			await this.vault.write(path, base);
			// Read back (§6.4: "An update file is deleted only after a base that contains it has been read back").
			if ((await sha256(await bytesOf(this.vault, path))) !== sha) throw new Error(`compaction of ${id}: the base did not read back`);
			const gone = [...absorbed, ...bases.map((e) => e.path).filter((p) => p !== path)];
			// Held whole in the new base: erased, never Trashed, so compaction frees what it merged (deleted text included).
			for (const p of gone) await this.vault.remove(p, { trash: false }).catch(notFound);
			return gone.length > 0;
		});
	}

	/**
	 * Another device compacted `path` (a base or update file of `id`) away in Drive. Remove it here too, but only when
	 * this device's other bases hold all of it (`holds`); otherwise keep it, and the engine sends it up again, so no edit
	 * is ever lost to a compaction this device cannot confirm.
	 */
	async syncDropCompacted(id: string, path: string): Promise<boolean> {
		return this.withDeckLock(id, async () => {
			const files = await this.vault.list(deckMetaDir(id), { recursive: true }).catch(() => []);
			const mine = files.find((e) => e.path === path);
			if (!mine) return true;
			const others = files.filter((e) => BASE_RE.test(e.path) && e.path !== path);
			const bases = await Promise.all(others.map((e) => bytesOf(this.vault, e.path)));
			if (!holds(bases, await bytesOf(this.vault, path))) return false;
			await this.vault.remove(path, { trash: false }).catch(notFound);
			return true;
		});
	}

	/** The hooks the sync engine calls. */
	syncHooks() {
		return {
			refresh: (id: string) => this.syncRefresh(id),
			adopt: (id: string, steps: readonly { text: string; key: string }[], head: string | null) => this.syncAdopt(id, steps, head),
			remove: (id: string) => this.syncRemove(id),
			head: (id: string) => this.syncHead(id),
			promoteDue: () => this.promoteDue(),
			promoteAll: () => this.promoteAll(),
			unsaved: () => this.unsaved(),
			compact: (id: string) => this.syncCompact(id),
			dropCompacted: (id: string, path: string) => this.syncDropCompacted(id, path),
			reviewAnswered: (id: string, sha: string) => this.syncReviewAnswered(id, sha),
		};
	}
}

const DOC_RE = /\.yjsu?$/;
const BASE_RE = /\/base-[0-9a-f]+\.yjs$/;
const UPDATE_RE = /\/updates\/[^/]+\.yjsu$/;

/** Zero-padded, so a path listing sorts update files in the order they were written. */
const seqName = (n: number) => String(n).padStart(10, '0');

/** The slots no tab holds now, by the Web Locks' own record; null where the browser cannot say (then none is adopted). */
async function freeSlots(): Promise<Set<number> | null> {
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	if (!locks?.query) return null;
	try {
		const held = new Set(((await locks.query()).held ?? []).map((l) => l.name));
		const free = new Set<number>();
		for (let n = 0; n < SLOTS; n++) if (!held.has(`feybon-deck-slot-${n}`)) free.add(n);
		return free;
	} catch {
		return null;
	}
}

/** Hold the lowest free `feybon-deck-slot-<n>` Web Lock for the rest of this tab's life, or null without Web Locks. */
async function takeSlot(): Promise<number | null> {
	const locks = (globalThis.navigator as Navigator | undefined)?.locks;
	if (!locks?.request) return null;
	for (let n = 0; n < SLOTS; n++) {
		const got = await new Promise<boolean>((resolve) => {
			locks
				.request(`feybon-deck-slot-${n}`, { ifAvailable: true }, (lock) => {
					resolve(!!lock);
					return lock ? new Promise<void>(() => {}) : undefined; // held until the tab closes
				})
				.catch(() => resolve(false));
		});
		if (got) return n;
	}
	return null;
}
