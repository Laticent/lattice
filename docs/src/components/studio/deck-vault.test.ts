// @vitest-environment node
// Vault slice 3: deck text in the storage vault. The shelf's guard, the move and its backup, the move-back, a
// stale tab's save, and a full disk. Driven against a memory vault pinned as the Studio's vault, and
// `fake-indexeddb` for the photo the backup must still hold.
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LockMode, memoryBlobs, memoryIndex, memoryLocks, openMemoryVault, openVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { noticeTexts } from '@/test/notices';
import { endPageTimers } from '@/test/page-timers';
import { deckUndoSettled, hydrate, shelfEngine, UNSAVED_LS } from './deck-shelf-io';
import { DeckVault, deckPath } from './deck-vault';
import { DECK_BACKUP_KEY, moveDecksIntoVault, moveDecksOutOfVault, settleStorage } from './deck-vault-move';
import { DECKS, deckSource } from './decks';
import { LIBRARY_SCOPE, type NewMedia, saveMedia } from './media-store';
import { pinStudioVault } from './media-vault';
import { BACKED_UP_KEY, BACKUP_PATH, MAX_DEAD_ATTEMPTS } from './media-vault-move';
import { BOOT_SRC_LS, clearAllDecks, createDeck, DECK_DIRECTION_KEY, deckLoaded, deckMetaFor, deckSourceFor, decksReady, deckVaultSettled, freeStagedDeck, loadCheckpoints, loadDeckList, loadSource, onDeckMerged, onSourceWriteError, purgeDeckDelete, resetShelfForTests, restoreDeckDelete, SRC_PREFIX, saveActiveDeck, saveCheckpoint, saveSource, shelfInternals, sourceToOpen, stageDeckDelete, stagedAt, stagedDecks, textAwaited } from './studio-store';
import { saveSharedCopy } from './use-deck-wait';

const mem = installMemoryStorage();
endPageTimers();

const INDEX = 'feybon-studio-deck-index';
/** A fresh channel name per test, so two tests' tabs never hear each other. */
let channels = 0;
const deckA = '---\npalette: cuoio\n---\n# Alpha\n\n- one\n- two\n';
const deckB = '# Beta\n\n- three\n';
let vault: VaultHandle;
const text = async (path: string) => (await vault.read(path)).text();
const exists = async (path: string) => (await vault.list(path.slice(0, path.lastIndexOf('/')))).some((e) => e.path === path);

/** The pre-slice-3 shape: an index and one JSON-encoded key per edited deck. */
/** The shelf holds deck A as written, and an edit on top of it lands in its deck.md. */
async function savesOnTopOfDeckA(): Promise<void> {
	expect(loadSource('deck-a')).toBe(deckA);
	expect(saveSource('deck-a', `${deckA}- three\n`)).toBe(true);
	await deckVaultSettled();
	expect(await text(deckPath('deck-a'))).toBe(`${deckA}- three\n`);
}
function seedLegacy() {
	mem.set(INDEX, JSON.stringify([{ id: 'deck-a', title: 'Alpha', builtin: false }, { id: 'deck-b', title: 'Beta', builtin: false }]));
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(deckA));
	mem.set(SRC_PREFIX + 'deck-b', JSON.stringify(deckB));
}
const pack = (label: string) => async () => new Blob([`zip:${label}`]);
/** Run the move, calling `after(text, n)` each time deck-a's copy is written (try `n`, from 1), before its swap. */
async function moveWith<T = Awaited<ReturnType<typeof moveDecksIntoVault>>>(after: (text: string, n: number) => unknown, move = () => moveDecksIntoVault({ pack: pack('today') }) as Promise<T>): Promise<T> {
	const real = DeckVault.prototype.moveIn;
	let n = 0;
	DeckVault.prototype.moveIn = async function (this: DeckVault, id: string, text: string) {
		const back = await real.call(this, id, text);
		if (id === 'deck-a') after(text, ++n);
		return back;
	};
	try {
		return await move();
	} finally {
		DeckVault.prototype.moveIn = real;
	}
}
/** A save landing in `id`'s key: `text` with one more line. */
const typeInto = (id: string, text: string, line = '- typed meanwhile\n') => mem.set(SRC_PREFIX + id, JSON.stringify(`${text}${line}`));
/** The text of `id`'s deck file in the vault's Trash. */
const trashedText = async (id: string) => (await vault.readDeleted(deckPath(id))).text();
/** What a reload does to this tab: the in-memory shelf goes, localStorage and the vault stay. */
/** Hang the vault's writes that `when` picks (every one by default), as a reload cuts them off. `reached` resolves at the
 *  first hung write; `restore` puts the real write back. */
function hangWrites(when: (data: unknown) => boolean = () => true): { began: Promise<void>; reached: Promise<void>; restore: () => void } {
	const realWrite = vault.write.bind(vault);
	let hit!: () => void;
	const reached = new Promise<void>((r) => {
		hit = r;
	});
	let first!: () => void;
	/** A save has started to write: its text is taken, and a save after it is another one. */
	const began = new Promise<void>((r) => {
		first = r;
	});
	vault.write = ((p: string, d: never, m: never) => {
		first();
		if (!when(d)) return realWrite(p, d, m);
		hit();
		return new Promise(() => {});
	}) as never;
	return { began, reached, restore: () => void (vault.write = realWrite) };
}

/** Save `source` from the shell while the vault's writes hang, as a reload cuts the save off; the boot cache as it was. */
async function cutOffSave(id: string, source: string): Promise<string> {
	const hung = hangWrites();
	saveSource(id, source, { fromShell: true });
	const cached = mem.get(BOOT_SRC_LS) as string;
	await hung.reached;
	hung.restore();
	return cached;
}
function reload() {
	resetShelfForTests();
}

beforeEach(async () => {
	mem.clear();
	vault = await openMemoryVault();
	pinStudioVault(vault as never); // a memory vault stands in for the browser's
	reload();
});
afterEach(async () => {
	await deckVaultSettled();
	pinStudioVault(undefined);
});

describe('the move', () => {
	it('moves every deck in, reads each back, drops its key, and marks the index', async () => {
		seedLegacy();
		const r = await moveDecksIntoVault({ pack: pack('today') });
		expect(r).toMatchObject({ moved: 2, failed: 0 });
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		expect(await text(deckPath('deck-b'))).toBe(deckB);
		expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false);
		// (the index also gains the built-in welcome deck, migrateWelcome, which has no text of its own)
		expect(JSON.parse(mem.get(INDEX) as string).filter((e: { id: string; vault?: true }) => e.id.startsWith('deck-') && e.vault).length).toBe(2);
		const files = (await vault.list('.feybon/decks/deck-a', { recursive: true })).map((e) => e.path);
		expect(files.some((p) => /base-[0-9a-f]{64}\.yjs$/.test(p)), files.join(' ')).toBe(true);
		expect(files).toContain('.feybon/decks/deck-a/head.json');
		expect(loadSource('deck-a')).toBe(deckA);
		// A second run finds nothing to move and writes nothing.
		const before = (await vault.list('', { recursive: true })).length;
		expect(await moveDecksIntoVault({ pack: pack('again') })).toMatchObject({ moved: 0 });
		expect((await vault.list('', { recursive: true })).length).toBe(before);
	});
	it('leaves a deck in its key when it is saved to during the move', async () => {
		seedLegacy();
		const p = moveDecksIntoVault({ pack: async () => {
			mem.set(SRC_PREFIX + 'deck-b', JSON.stringify(`${deckB}- typed during the move\n`));
			return new Blob(['zip']);
		} });
		const r = await p;
		// deck-b was changed before it was read, so it moved with the new text; change it after the copy instead:
		expect(r.moved).toBe(2);
		seedLegacy();
		mem.set(INDEX, JSON.stringify([{ id: 'deck-c', title: 'C', builtin: false }]));
		mem.set(SRC_PREFIX + 'deck-c', JSON.stringify('# C\n'));
		const dv = new DeckVault({ vault, slot: 9 });
		const orig = dv.moveIn.bind(dv);
		// Simulate a save landing between the copy and the swap.
		const back = await orig('deck-c', '# C\n');
		mem.set(SRC_PREFIX + 'deck-c', JSON.stringify('# C typed\n'));
		const { takeDeckIntoVault } = await import('./deck-shelf-io');
		expect(takeDeckIntoVault('deck-c', JSON.stringify('# C\n'), back as string)).toBe(false);
		expect(mem.get(SRC_PREFIX + 'deck-c')).toBe(JSON.stringify('# C typed\n'));
		expect(loadSource('deck-c')).toBe('# C typed\n'); // the key still wins
	});
});

/** Two tabs: two handles on one store, joined by a BroadcastChannel as the browser's are, so a write of one reaches the other as a
 *  `remote` change. */
async function twoVaults(name: string) {
	const shared = { blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() };
	const tab = () => openVault({ ...shared, channel: new BroadcastChannel(`deck-vault-${name}-${Math.trunc(performance.timeOrigin)}`) });
	return [await tab(), await tab()] as const;
}

describe('another tab saves while this tab reads the vault (#33, deck-vault.spec.ts "two tabs")', () => {
	it('this tab ends on that save, not the text it read before it', async () => {
		const [a, b] = await twoVaults('two-tabs');
		const tabB = new DeckVault({ vault: b, slot: 1 });
		await tabB.save('d', '', '# D\n\n- one\n');
		pinStudioVault(a as never);
		reload();
		// Tab A's read of every deck finishes, then is held open: tab B saves in that moment.
		let release!: () => void;
		const gate = new Promise<void>((r) => {
			release = r;
		});
		let read!: () => void;
		const readDone = new Promise<void>((r) => {
			read = r;
		});
		const readAll = DeckVault.prototype.readAll;
		const spy = vi.spyOn(DeckVault.prototype, 'readAll').mockImplementation(async function (this: DeckVault) {
			const out = await readAll.call(this);
			read();
			await gate;
			return out;
		});
		try {
			const ready = decksReady();
			await readDone;
			const heard = new Promise<void>((r) => a.watch((cs) => cs.some((c) => c.origin === 'remote') && r()));
			await tabB.save('d', '# D\n\n- one\n', '# D\n\n- one\n- from tab B\n');
			await heard; // tab A's vault has the remote change, before its read returns
			release();
			await ready;
			await vi.waitFor(() => expect(loadSource('d')).toBe('# D\n\n- one\n- from tab B\n'));
		} finally {
			spy.mockRestore();
			await a.close?.();
			await b.close?.();
		}
	});
});

describe('a read that was out while the person typed does not roll the editor back (checker finding 1)', () => {
	it('keeps the local edit and the other tab\'s line when the replayed read lands after the edit', async () => {
		const [a, b] = await twoVaults('rollback');
		const tabB = new DeckVault({ vault: b, slot: 1 });
		const v1 = '# D\n\n- one\n';
		await tabB.save('d', '', v1);
		pinStudioVault(a as never);
		reload();
		let releasedRead = false;
		let releaseRead!: () => void;
		const readGate = new Promise<void>((r) => {
			releaseRead = () => {
				releasedRead = true;
				r();
			};
		});
		let readOut!: () => void;
		const readStarted = new Promise<void>((r) => {
			readOut = r;
		});
		const readAll = DeckVault.prototype.readAll;
		const allSpy = vi.spyOn(DeckVault.prototype, 'readAll').mockImplementation(async function (this: DeckVault) {
			const out = await readAll.call(this);
			readOut();
			await readGate;
			return out;
		});
		// The replay's readDeck is held, so the person's edit lands while it is out.
		let releaseDeck!: () => void;
		const deckGate = new Promise<void>((r) => {
			releaseDeck = r;
		});
		let deckOut!: () => void;
		const deckStarted = new Promise<void>((r) => {
			deckOut = r;
		});
		const readDeck = DeckVault.prototype.readDeck;
		let gated = false;
		const deckSpy = vi.spyOn(DeckVault.prototype, 'readDeck').mockImplementation(async function (this: DeckVault, id: string) {
			const out = await readDeck.call(this, id);
			// Only the shelf's first read after hydrate (the replay) is held; tab B's own saves read freely.
			if (this === tabB || gated || !releasedRead) return out;
			gated = true;
			deckOut();
			await deckGate;
			return out;
		});
		try {
			const ready = decksReady();
			await readStarted;
			const heard = new Promise<void>((r) => a.watch((cs) => cs.some((c) => c.origin === 'remote') && r()));
			await tabB.save('d', v1, `${v1}- from tab B\n`);
			await heard;
			releaseRead();
			await ready;
			await deckStarted; // the replay's read is out, holding tab B's text
			expect(saveSource('d', `${v1}- typed here\n`)).toBe(true);
			releaseDeck();
			await deckVaultSettled();
			// Typed at one spot in two tabs before either saw the other: both lines stay, in either order.
			await vi.waitFor(() => expect((loadSource('d') ?? '').split('\n').sort()).toEqual(`${v1}- typed here\n- from tab B\n`.split('\n').sort()));
		} finally {
			allSpy.mockRestore();
			deckSpy.mockRestore();
			await a.close?.();
			await b.close?.();
		}
	});
});

describe('another tab\'s saves read out of order: the newest read lands (typed-text-invariant:216)', () => {
	// Two tabs: two handles on one store, joined by a BroadcastChannel, so tab B's writes reach tab A as `remote` changes.
	// Each of tab A's reads of deck `n` is a step the test holds and lets go of, so it picks the order the reads finish in.
	type Step = { hold: boolean; fail?: boolean; started: Promise<void>; release: () => void; returned?: Promise<string | null> };
	const cut = '# Made in tab B\n\n-';
	const whole = `${cut} the whole line\n`;
	async function twoTabs(name: string, plan: { hold: boolean; fail?: boolean }[]) {
		const shared = { blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() };
		const ch = `${name}-${Math.trunc(performance.timeOrigin)}`;
		const a = await openVault({ ...shared, channel: new BroadcastChannel(ch) });
		const b = await openVault({ ...shared, channel: new BroadcastChannel(ch) });
		const tabB = new DeckVault({ vault: b, slot: 1 });
		pinStudioVault(a as never);
		reload();
		await decksReady();
		const steps: Step[] = plan.map((p) => {
			let release!: () => void;
			let start!: () => void;
			const held = new Promise<void>((r) => {
				release = r;
			});
			const started = new Promise<void>((r) => {
				start = r;
			});
			return Object.assign({ ...p, started, release }, { held, start });
		}) as (Step & { held: Promise<void>; start: () => void })[];
		let calls = 0;
		const hear = DeckVault.prototype.hear;
		const spy = vi.spyOn(DeckVault.prototype, 'hear').mockImplementation(function (this: DeckVault, id: string) {
			const step = this === tabB || id !== 'n' ? undefined : (steps[calls++] as (typeof steps)[number] & { held: Promise<void>; start: () => void } | undefined);
			const p = (async () => {
				const out = await hear.call(this, id);
				if (!step) return out;
				step.start();
				if (step.hold) await step.held;
				// A read that failed: the shelf's callers read a throw as "nothing found".
				if (step.fail) throw new Error('injected read failure');
				return out;
			})();
			// The promise the shelf's handler is chained on: awaiting it runs after that handler, which registered first.
			if (step) step.returned = p.catch(() => null);
			return p;
		});
		/** The deck index both tabs share lists `n` as a vault deck, as tab B's first save marks it before it writes. */
		const listN = () => {
			const index = JSON.parse((mem.get(INDEX) as string) ?? '[]');
			mem.set(INDEX, JSON.stringify([...index, { id: 'n', title: 'Made in tab B', builtin: false, vault: true }]));
		};
		const done = async () => {
			spy.mockRestore();
			await a.close?.();
			await b.close?.();
		};
		/** Tab B saves the deck twice, and tab A's watch has started a read of each: the opening most tests here share. */
		const twoSavesHeard = async () => {
			listN();
			await tabB.save('n', '', cut);
			await steps[0].started; // the watch reads the first save
			await tabB.save('n', cut, whole);
			await steps[1].started; // and the last, from the same shelf
		};
		return { tabB, steps, listN, twoSavesHeard, done };
	}

	it('a save heard before the shell listens: the next save here takes no line of it out, and the shell hears it once it listens', async () => {
		const t = await twoTabs('deck-vault-before-shell', []);
		try {
			t.listN();
			await t.tabB.save('n', '', whole);
			await vi.waitFor(() => expect(loadSource('n')).toBe(whole));
			saveActiveDeck('n', 0); // the editor shows `whole`
			await t.tabB.save('n', whole, `- theirs\n${whole}`);
			await vi.waitFor(() => expect(loadSource('n')).toBe(`- theirs\n${whole}`));
			const heard: unknown[] = [];
			onDeckMerged((e) => heard.push(e))();
			expect(heard).toEqual([{ deckId: 'n', from: whole, text: `- theirs\n${whole}` }]);
			saveSource('n', `${whole}- mine\n`, { fromShell: true }); // typed on what the editor still shows
			await deckVaultSettled();
			await vi.waitFor(() => expect(loadSource('n')).toBe(`- theirs\n${whole}- mine\n`));
		} finally {
			await t.done();
		}
	});
	it('two saves heard before the first read lands: this tab ends on the last save', async () => {
		// Tab A's watch hears two of tab B's quick saves before its read of the first lands, so both reads start from
		// the same shelf. The first lands first. Its text once made the last read fail the shelf check, and the tab kept a
		// copy cut off mid-typing (studio-smoke run 51852033083: "# Made in tab A", a blank line and "-").
		const t = await twoTabs('deck-vault-two-reads', [{ hold: true }, { hold: true }]);
		try {
			await t.twoSavesHeard();
			t.steps[0].release();
			await t.steps[0].returned; // the first read has returned and its handler has run
			t.steps[1].release();
			await deckVaultSettled();
			await vi.waitFor(() => expect(loadSource('n')).toBe(whole));
		} finally {
			await t.done();
		}
	});

	it("the list's read of a lost deck, overtaken by the watch's read of a later save: this tab ends on the later save", async () => {
		// Tab A's shelf has lost the deck (the drop studio-deleted:361 names), so its list reads it again
		// (`readLostDecks`) while tab B is still typing; tab B's last save reaches tab A's watch, which reads again. The
		// list's read lands first with the cut-off text.
		const t = await twoTabs('deck-vault-lost-read', [{ hold: false }, { hold: true }, { hold: true }]);
		try {
			t.listN();
			await t.tabB.save('n', '', cut);
			await t.steps[0].started; // the watch's read of the first save lands
			await t.steps[0].returned;
			shelfInternals.shelf.delete('n');
			shelfInternals.noteShelfDrop('n', 'this test');
			const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
			loadDeckList(); // listed, not on this shelf: the list reads it
			await t.steps[1].started;
			await t.tabB.save('n', cut, whole);
			await t.steps[2].started; // the watch reads the last save
			t.steps[1].release();
			await t.steps[1].returned;
			t.steps[2].release();
			await deckVaultSettled();
			await vi.waitFor(() => expect(loadSource('n')).toBe(whole));
			warn.mockRestore();
		} finally {
			await t.done();
		}
	});

	it('a newer read that fails, with two older reads still out: the newer of the two lands, not the first back', async () => {
		// Three reads of one deck: the watch's of two quick saves, and the list's, which fails. The list's read gives up its
		// place to the newest read still out, not to every older one: the first back must not land before it.
		const t = await twoTabs('deck-vault-three-reads', [{ hold: true }, { hold: true }, { hold: false, fail: true }]);
		try {
			await t.twoSavesHeard();
			loadDeckList(); // not on this shelf: the list reads it, and that read fails
			await t.steps[2].started;
			await t.steps[2].returned;
			await deckVaultSettled();
			t.steps[0].release();
			await t.steps[0].returned; // the first read back
			t.steps[1].release();
			await t.steps[1].returned;
			expect(loadSource('n')).toBe(whole);
		} finally {
			await t.done();
		}
	});

	it('a newer read that fails after the older one returned: the deck is read again, not left unread', async () => {
		// The order the code review named: the older read returns first and is dropped for the newer one, which then fails.
		// The tab reads the deck again rather than keep no text for it until the next change.
		const t = await twoTabs('deck-vault-read-again', [{ hold: true }, { hold: true, fail: true }, { hold: false }]);
		try {
			await t.twoSavesHeard();
			t.steps[0].release();
			await t.steps[0].returned; // the older read returned: dropped, a newer read is out
			t.steps[1].release();
			await t.steps[2].started; // the failure starts the read again
			await t.steps[2].returned;
			expect(loadSource('n')).toBe(whole);
		} finally {
			await t.done();
		}
	});

	it("a save typed on an older copy keeps the other tab's later lines: a stale copy never deletes words", async () => {
		// The worst case of the stale copy this fixes: tab A holds tab B's deck cut off mid-typing, and the person types
		// there. The save merges three ways from the text tab A's editor holds, so tab B's last line stays in the vault.
		const t = await twoTabs('deck-vault-stale-save', []);
		try {
			t.listN();
			await t.tabB.save('n', '', cut);
			await t.tabB.save('n', cut, whole);
			shelfInternals.shelf.set('n', { text: cut, base: cut }); // the copy tab A kept before this fix
			const typed = `${cut}\n- typed on the older copy\n`;
			expect(saveSource('n', typed)).toBe(true);
			await deckVaultSettled();
			const stored = await t.tabB.readDeck('n');
			expect(stored).toContain('the whole line');
			expect(stored).toContain('typed on the older copy');
			await vi.waitFor(() => expect(loadSource('n')).toBe(stored));
		} finally {
			await t.done();
		}
	});

	it("a newer read that fails gives the older read its place: the deck is not left unread", async () => {
		// The watch's read of tab B's save is out when the list's read of the same deck starts and fails. The older read
		// is then the newest text this tab can get, so it lands; dropping both left the deck with no text on the shelf.
		const t = await twoTabs('deck-vault-failed-read', [{ hold: true }, { hold: false, fail: true }]);
		try {
			t.listN();
			await t.tabB.save('n', '', cut);
			await t.steps[0].started; // the watch's read holds the saved text
			loadDeckList(); // not on this shelf: the list reads it, and that read fails
			await t.steps[1].started;
			await t.steps[1].returned;
			await deckVaultSettled(); // the list's read has been handled
			t.steps[0].release();
			await t.steps[0].returned;
			expect(loadSource('n')).toBe(cut);
		} finally {
			await t.done();
		}
	});
});

describe('two tabs on a built-in deck that was never saved (#4603)', () => {
	// Such a deck has no entry on this tab's shelf, so the text the tab OPENED is the only base a merge can use.
	// Tab A is the real store; tab B is a second engine on the same vault, saving as a tab with this fix does.
	const welcome = DECKS.find((d) => d.id === 'welcome') as (typeof DECKS)[number];
	const shipped = deckSource(welcome);
	const lines = shipped.split('\n');
	/** The shipped text with one line added after line `n`, so two tabs' edits can sit apart. */
	const plus = (n: number, line: string, from = lines) => [...from.slice(0, n), line, ...from.slice(n)].join('\n');
	const markSaved = (id: string) => {
		const index = JSON.parse(mem.get(INDEX) ?? JSON.stringify(DECKS.map((d) => ({ id: d.id, title: d.title, builtin: true })))) as { id: string; vault?: true }[];
		mem.set(INDEX, JSON.stringify(index.map((e) => (e.id === id ? { ...e, vault: true } : e))));
	};
	/** This tab opens `deck` as the shell does, with the vault read and the deck never saved. */
	async function openHere(deck = welcome): Promise<string> {
		saveActiveDeck(deck.id, 0);
		const shown = sourceToOpen(deck);
		await decksReady();
		return textAwaited(deck.id) ? deckSourceFor(deck) : shown;
	}
	/** The other tab's save, through a second handle on this vault, marked in the shared index first as a real tab does. */
	async function twoTabs(name: string, run: (tabB: DeckVault) => Promise<void>) {
		const shared = { blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() };
		const ch = `${name}-${Math.trunc(performance.timeOrigin)}`;
		vault = await openVault({ ...shared, channel: new BroadcastChannel(ch) });
		const b = await openVault({ ...shared, channel: new BroadcastChannel(ch) });
		pinStudioVault(vault as never);
		reload();
		const heard: { from: string; text: string }[] = [];
		const stop = onDeckMerged((e) => heard.push({ from: e.from, text: e.text }));
		heardHere = heard;
		try {
			await run(new DeckVault({ vault: b, slot: 1 }));
			await deckVaultSettled();
		} finally {
			stop();
			await vault.close?.();
			await b.close?.();
		}
	}
	let heardHere: { from: string; text: string }[] = [];

	it.each(DECKS.map((d) => [d.id, d] as const))('%s: the other tab\'s first save reaches this tab as a change from the text it opened', async (id, deck) => {
		await twoTabs(`never-heard-${id}`, async (tabB) => {
			const shown = await openHere(deck);
			expect(shown).toBe(deckSource(deck));
			const theirs = `${shown}\n- from tab B\n`;
			markSaved(id);
			await tabB.save(id, shown, theirs);
			await vi.waitFor(() => expect(loadSource(id)).toBe(theirs));
			// `from` is what the editor shows, so the shell takes the change (deck-shelf-shell.ts).
			expect(heardHere).toEqual([{ from: shown, text: theirs }]);
			// Typed here before the change was taken: the save still merges against the text this tab opened.
			expect(saveSource(id, `- from tab A\n${shown}`, { fromShell: true })).toBe(true);
			await deckVaultSettled();
			expect(await text(deckPath(id))).toBe(`- from tab A\n${theirs}`);
		});
	});

	it('both tabs type at once: a save made before this tab heard the other keeps both edits', async () => {
		await twoTabs('never-at-once', async (tabB) => {
			await openHere();
			await tabB.save('welcome', shipped, plus(2, 'B'));
			// The other tab's mark is not in yet: to this tab the deck is still new.
			expect(shelfInternals.isVaultDeck('welcome')).toBe(false);
			expect(saveSource('welcome', plus(9, 'A'), { fromShell: true })).toBe(true);
			await deckVaultSettled();
			expect(await text(deckPath('welcome'))).toBe(plus(2, 'B', plus(9, 'A').split('\n')));
		});
	});

	it('the other tab marked the deck saved, and this tab has not heard it: the save is taken, not refused', async () => {
		await twoTabs('never-marked', async (tabB) => {
			await openHere();
			markSaved('welcome'); // the other tab marks the deck before its text reaches the vault
			expect(saveSource('welcome', plus(9, 'A'), { fromShell: true })).toBe(true);
			// One after the other: browser tabs share the deck's Web Lock, which two engines in Node do not.
			await deckVaultSettled();
			await tabB.save('welcome', shipped, plus(2, 'B'));
			const both = plus(2, 'B', plus(9, 'A').split('\n'));
			await vi.waitFor(() => expect(loadSource('welcome')).toBe(both));
			expect(await text(deckPath('welcome'))).toBe(both);
		});
	});

	it('a new version ships another welcome text: this tab merges from the text it opened', async () => {
		await twoTabs('never-version', async (tabB) => {
			await openHere();
			const was = welcome.slides;
			const next = ['# A newer welcome', ...was.slice(1)];
			try {
				// The other tab runs the newer version. This tab's list is read again with that text in place, as nothing in a
				// real tab can do; the base still has to be the text on this tab's screen.
				welcome.slides = next;
				loadDeckList();
				const newer = deckSource(welcome);
				markSaved('welcome');
				await tabB.save('welcome', newer, `${newer}\n- B`);
				await vi.waitFor(() => expect(loadSource('welcome')).toBe(`${newer}\n- B`));
				expect(heardHere[0].from).toBe(shipped);
				saveSource('welcome', shipped.replace('## Where to start.', '## Where to start, A.'), { fromShell: true });
				await deckVaultSettled();
				expect(await text(deckPath('welcome'))).toBe(`${newer.replace('## Where to start.', '## Where to start, A.')}\n- B`);
			} finally {
				welcome.slides = was;
			}
		});
	});

	it('a saved deck this tab has not read yet is still refused: its built-in text is a stand-in, never a base', async () => {
		markSaved('welcome');
		await new DeckVault({ vault, slot: 7 }).save('welcome', '', '# My own words\n');
		saveActiveDeck('welcome', 0);
		expect(deckSourceFor(welcome)).toBe(shipped);
		expect(saveSource('welcome', `${shipped}\n- typed on the stand-in`, { fromShell: true })).toBe(false);
		const heard: string[] = [];
		const stop = onDeckMerged((e) => heard.push(e.from));
		await decksReady();
		stop();
		// Not from the stand-in: the shell would take that as an edit, and Undo would bring the stand-in back.
		expect(heard).toEqual(['# My own words\n']);
		expect(await text(deckPath('welcome'))).toBe('# My own words\n');
	});

	it('deleted and brought back by Undo, unsaved: the other tab\'s save and this tab\'s both stay', async () => {
		await twoTabs('never-undo', async (tabB) => {
			await openHere();
			expect(stageDeckDelete('welcome')).toBe(true);
			expect(restoreDeckDelete('welcome')).toBe(true);
			saveActiveDeck('welcome', 0);
			expect(deckSourceFor(welcome)).toBe(shipped); // the shell opens it again
			markSaved('welcome');
			await tabB.save('welcome', shipped, plus(2, 'B'));
			await vi.waitFor(() => expect(loadSource('welcome')).toBe(plus(2, 'B')));
			saveSource('welcome', plus(9, 'A'), { fromShell: true });
			await deckVaultSettled();
			expect(await text(deckPath('welcome'))).toBe(plus(2, 'B', plus(9, 'A').split('\n')));
		});
	});

	it('deleted for good, then saved again elsewhere: the text opened before the delete is not a base any more', async () => {
		await openHere();
		expect(stageDeckDelete('welcome')).toBe(true);
		expect(purgeDeckDelete('welcome')).toBe(true);
		await deckVaultSettled();
		// Another tab restored it with other words, and this tab has not read them: a save here is refused, as for any deck.
		mem.set(INDEX, JSON.stringify([{ id: 'welcome', title: 'W', builtin: true, vault: true }]));
		expect(saveSource('welcome', `${shipped}\n- stale`, { fromShell: true })).toBe(false);
	});

	/** What the other tab's boot move does with this deck's localStorage key: into the vault, marked, the key gone. */
	async function movedByTabB(tabB: DeckVault): Promise<void> {
		await tabB.moveIn('welcome', JSON.parse(mem.get(SRC_PREFIX + 'welcome') as string));
		markSaved('welcome');
		mem.delete(SRC_PREFIX + 'welcome');
	}
	/** Open here with the vault not read yet, type `- x` (which goes to the deck's key), and let the other tab move it. */
	async function typedBeforeTheVault(tabB: DeckVault): Promise<string> {
		saveActiveDeck('welcome', 0);
		const typed = `${deckSourceFor(welcome)}\n- x`;
		expect(saveSource('welcome', typed, { fromShell: true })).toBe(true);
		expect(mem.has(SRC_PREFIX + 'welcome')).toBe(true);
		await movedByTabB(tabB);
		return typed;
	}
	const savedHere = async (next: string) => {
		expect(saveSource('welcome', next, { fromShell: true })).toBe(true);
		await decksReady();
		await deckVaultSettled();
		return text(deckPath('welcome'));
	};

	it('typed before the vault was read, then moved in by the other tab: a line still unsaved here does not double the first', async () => {
		await twoTabs('never-key-heard', async (tabB) => {
			const typed = await typedBeforeTheVault(tabB);
			await decksReady();
			expect(await savedHere(`${typed}\n- y`)).toBe(`${typed}\n- y`);
		});
	});

	it('the same, with the next line saved before the vault was read', async () => {
		await twoTabs('never-key-early', async (tabB) => {
			const typed = await typedBeforeTheVault(tabB);
			expect(await savedHere(`${typed}\n- y`)).toBe(`${typed}\n- y`);
		});
	});

	it('the same, and a line deleted in that window stays deleted', async () => {
		await twoTabs('never-key-delete', async (tabB) => {
			await typedBeforeTheVault(tabB);
			expect(await savedHere(`${shipped}\n- y`)).toBe(`${shipped}\n- y`);
		});
	});

	it('opened again over what its key holds: that text is the base, not the one first opened', async () => {
		await twoTabs('never-key-reopened', async (tabB) => {
			saveActiveDeck('welcome', 0);
			deckSourceFor(welcome);
			mem.set(SRC_PREFIX + 'welcome', JSON.stringify(`${shipped}\n- x`)); // the other tab typed into the key
			const shown = deckSourceFor(welcome);
			expect(shown).toBe(`${shipped}\n- x`);
			await movedByTabB(tabB);
			expect(await savedHere(`${shown}\n- y`)).toBe(`${shown}\n- y`);
		});
	});

	it('opened after the other tab marked it and before its text landed: neither lost nor doubled', async () => {
		await twoTabs('never-between', async (tabB) => {
			markSaved('welcome');
			await openHere(); // reads a vault with no file for the deck, and takes the mark off
			await tabB.save('welcome', shipped, plus(2, 'B'));
			expect(await savedHere(plus(9, 'A'))).toBe(plus(2, 'B', plus(9, 'A').split('\n')));
		});
	});

	it('its first save lands after a switch away: opened again, a line deleted from it stays deleted', async () => {
		await openHere();
		expect(saveSource('welcome', `${shipped}\n- x`)).toBe(true); // no longer the open deck: use-local-save's save for it
		await deckVaultSettled();
		expect(deckSourceFor(welcome)).toBe(`${shipped}\n- x`);
		expect(await savedHere(shipped)).toBe(shipped);
	});

	it('its first save, cut off by a reload, is saved again when the vault still holds the text it was typed over', async () => {
		await openHere();
		await new DeckVault({ vault, slot: 7 }).save('welcome', shipped, shipped); // another tab typed, and took it back
		const typed = plus(9, 'A');
		const cached = await cutOffSave('welcome', typed);
		expect(JSON.parse(cached)).toMatchObject({ id: 'welcome', text: typed, v: 1 });
		mem.set(BOOT_SRC_LS, cached);
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('welcome'))).toBe(typed);
	});
});

describe('a move that leaves decks behind says why (#33)', () => {
	// deck-vault.spec.ts "pre-slice-3" (:148 then) failed once in moved(): the key stayed with no record of why. Each way
	// a deck stays in its key now names itself in the warning, so the next red explains itself.
	it('names a throw outside the per-deck step, which the boot call would otherwise swallow', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			seedLegacy();
			// Opening the deck shelf watches the vault, after the backup step and outside the per-deck try: make that throw.
			const watch = vault.watch;
			vault.watch = (() => {
				throw new Error('vault gone mid-move');
			}) as never;
			try {
				const r = await moveDecksIntoVault({ pack: pack('today') });
				expect(r).toMatchObject({ stopped: 'threw', cause: expect.stringContaining('vault gone mid-move') });
				expect(warn.mock.calls.filter(([m]) => String(m).includes('deck move left decks'))).toEqual([[expect.stringMatching(/stopped: threw: .*vault gone mid-move/)]]);
				expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(true); // nothing moved: the key still wins every read
			} finally {
				vault.watch = watch;
			}
		} finally {
			warn.mockRestore();
		}
	});
	it.each([
		['its key changed during the move (a save landed)', (id: string, text: string) => {
			mem.set(SRC_PREFIX + id, JSON.stringify(`${text}- typed meanwhile\n`));
			return text;
		}],
		['the vault read back different text', (_id: string, text: string) => `${text}- not what was written\n`],
		['the vault read back nothing', () => null],
		['the vault write failed: disk gone', () => {
			throw new Error('disk gone');
		}],
	] as const)('names the cause when a deck stays in its key: %s', async (cause, moveIn) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const real = DeckVault.prototype.moveIn;
		DeckVault.prototype.moveIn = async function (this: DeckVault, id: string, text: string) {
			if (id !== 'deck-a') return real.call(this, id, text);
			await real.call(this, id, text);
			return moveIn(id, text) as string | null;
		};
		try {
			seedLegacy();
			const r = await moveDecksIntoVault({ pack: pack('today') });
			expect(r).toMatchObject({ moved: 1, failed: 1, reasons: [`deck-a: ${cause}`] });
			expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(true); // the key still wins every read
			expect(warn.mock.calls.filter(([m]) => String(m).includes('deck move left decks'))).toEqual([[expect.stringContaining(`1 failed, 1 moved: deck-a: ${cause}`)]]);
		} finally {
			DeckVault.prototype.moveIn = real;
			warn.mockRestore();
		}
	});

	// studio-deleted.spec.ts's setup (`newDeckInVault`, 1 in 25 under load): a new deck typed into in the boot's first
	// seconds had a save land mid-move, and stayed in its key until the next start. It goes round again now.
	it('moves a deck whose key a save changed mid-move on the next try, with the saved text', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			seedLegacy();
			let tries = 0;
			const r = await moveWith((text, n) => {
				tries = n;
				if (n === 1) typeInto('deck-a', text);
			});
			expect(r).toMatchObject({ moved: 2, failed: 0 });
			expect(tries).toBe(2); // the refused swap, then the one that took
			expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false); // a vault deck now
			expect(loadSource('deck-a')).toBe(`${deckA}- typed meanwhile\n`);
			expect(warn.mock.calls.filter(([m]) => String(m).includes('deck move left decks'))).toEqual([]);
		} finally {
			warn.mockRestore();
		}
	});

	it.each([
		[2, { moved: 2, failed: 0 }],
		[3, { moved: 1, failed: 1, reasons: ['deck-a: its key changed during the move (a save landed)'] }],
	] as const)('tries a deck three times: %i saves mid-move gives %o', async (saves, want) => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			seedLegacy();
			expect(await moveWith((text, n) => n <= saves && typeInto('deck-a', text, `- save ${n}\n`))).toMatchObject(want);
			expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(saves === 3); // left in its key only past the third try
		} finally {
			warn.mockRestore();
		}
	});

	it('a deck typed in at every try moves when the typing pauses, not at the next start', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			seedLegacy();
			mem.set(DECK_BACKUP_KEY, '1');
			let pauses = 0;
			const typing = async () => {
				// Still typing in the first pause: no round of the move then.
				if (++pauses === 1) typeInto('deck-a', JSON.parse(mem.get(SRC_PREFIX + 'deck-a') as string), '- and on\n');
			};
			let tries = 0;
			await moveWith((text, n) => {
				tries = n;
				if (n <= 3) typeInto('deck-a', text, `- save ${n}\n`);
			}, () => settleStorage(typing));
			expect([pauses, tries]).toEqual([2, 4]);
			expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false);
			expect(await (await vault.read(deckPath('deck-a'))).text()).toBe(`${deckA}- save 1\n- save 2\n- save 3\n- and on\n`);
			expect(warn.mock.calls.flat().join()).toContain('when the typing pauses');
		} finally {
			warn.mockRestore();
		}
	});

	// The deck deleted between two tries (a save landed, then its delete's Undo window ended): the move stops on it, and
	// the file the first try wrote goes to the Trash with the delete, so no live copy lists the deck again.
	it('stops on a deck deleted between tries, and leaves no live file of it', async () => {
		seedLegacy();
		await decksReady();
		const r = await moveWith((text, n) => {
			if (n > 1) return;
			typeInto('deck-a', text);
			expect(stageDeckDelete('deck-a')).toBe(true);
			expect(purgeDeckDelete('deck-a')).toBe(true);
		});
		expect(r).toMatchObject({ moved: 1, failed: 0 });
		await deckVaultSettled();
		expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false);
		expect((await vault.list('Decks')).map((e) => e.path)).not.toContain(deckPath('deck-a'));
		// The Trash holds the text as last typed, not the first try's older copy.
		expect(await trashedText('deck-a')).toBe(`${deckA}- typed meanwhile\n`);
		reload();
		await decksReady();
		expect(JSON.parse(mem.get(INDEX) as string).some((e: { id: string }) => e.id === 'deck-a')).toBe(false);
	});

	// Staged for delete between tries (a save landed, then the person deleted it, the Undo still open): the key stays for
	// the Undo, but the deck is off the list, so the move leaves it as it found it.
	it('leaves a deck staged for delete between tries in its key, for its Undo', async () => {
		seedLegacy();
		await decksReady();
		const r = await moveWith((text, n) => {
			if (n > 1) return;
			typeInto('deck-a', text);
			expect(stageDeckDelete('deck-a')).toBe(true);
		});
		expect(r).toMatchObject({ moved: 1, failed: 0 });
		expect(mem.get(SRC_PREFIX + 'deck-a')).toBe(JSON.stringify(`${deckA}- typed meanwhile\n`));
		expect(stagedDecks().map((d) => d.id)).toEqual(['deck-a']);
		expect(restoreDeckDelete('deck-a')).toBe(true);
		expect(loadSource('deck-a')).toBe(`${deckA}- typed meanwhile\n`); // the Undo brings back what was typed
	});

	// The checker's case on #4489: deleted while the first try copies it (no save at all), then the tab closes inside the
	// Undo window. The move leaves the off-list deck in its key, so the next start's purge sends its real text to the
	// Trash, never the new-deck template merged over the copy.
	it('leaves a deck staged during its first copy in its key, so a later purge keeps its real text', async () => {
		seedLegacy();
		await decksReady();
		expect(await moveWith(() => expect(stageDeckDelete('deck-a')).toBe(true))).toMatchObject({ moved: 1, failed: 0 });
		expect(mem.get(SRC_PREFIX + 'deck-a')).toBe(JSON.stringify(deckA)); // still in its key, for the Undo
		reload(); // the tab closed in the Undo window
		await decksReady();
		expect(purgeDeckDelete('deck-a')).toBe(true);
		await deckVaultSettled();
		expect(await trashedText('deck-a')).toBe(deckA);
	});

	// A purge whose deck has no text of its own here (no key, nothing on the shelf) keeps a canonical stand-in: it goes in
	// only when the vault has no file, and never replaces one, whatever left that file there.
	it('never writes a stand-in text over a file the vault already holds', async () => {
		mem.set(INDEX, JSON.stringify([{ id: 'deck-x', title: 'Ex', builtin: false }]));
		await decksReady();
		const dv = new DeckVault({ vault, slot: 7 });
		await dv.save('deck-x', '', '# The real deck\n\n- its text\n');
		reload();
		await decksReady();
		mem.set(INDEX, JSON.stringify([{ id: 'deck-x', title: 'Ex', builtin: false }])); // listed, but not marked a vault deck
		expect(stageDeckDelete('deck-x')).toBe(true);
		expect(purgeDeckDelete('deck-x')).toBe(true);
		await deckVaultSettled();
		expect(await trashedText('deck-x')).toBe('# The real deck\n\n- its text\n');
	});

	it('warns once with the reason when it stops or a deck fails, and stays quiet when every deck moves', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			seedLegacy();
			expect((await moveDecksIntoVault({ pack: async () => { throw new Error('out of memory'); } })).stopped).toBe('backup-failed');
			expect(warn.mock.calls.filter(([m]) => String(m).includes('deck move left decks'))).toEqual([[expect.stringContaining('stopped: backup-failed: the backup could not be rewritten: out of memory')]]);
			warn.mockClear();
			expect(await moveDecksIntoVault({ pack: pack('today') })).toMatchObject({ moved: 2, failed: 0 });
			expect(warn.mock.calls.filter(([m]) => String(m).includes('deck move left decks'))).toEqual([]);
			mem.set(SRC_PREFIX + 'deck-a', '{not json');
			mem.set(INDEX, JSON.stringify([{ id: 'deck-a', title: 'A', builtin: false }]));
			expect(await moveDecksIntoVault({ pack: pack('again') })).toMatchObject({ failed: 1 });
			expect(warn.mock.calls.filter(([m]) => String(m).includes('deck move left decks'))).toEqual([[expect.stringContaining('1 failed, 0 moved: deck-a: its key does not hold a deck')]]);
		} finally {
			warn.mockRestore();
		}
	});
});

describe('the backup (storage desk D1)', () => {
	it("rewrites slice 2's one backup in place, through a checked temp file", async () => {
		await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
		mem.set(BACKED_UP_KEY, '1');
		seedLegacy();
		expect(await moveDecksIntoVault({ pack: pack('today') })).toMatchObject({ backup: 'rewritten', moved: 2 });
		expect(await text(BACKUP_PATH)).toBe('zip:today');
		expect(await exists(`${BACKUP_PATH}.tmp`)).toBe(false);
		expect((await vault.list('.feybon/backups')).length).toBe(1); // still ONE backup
		expect(mem.get(DECK_BACKUP_KEY)).toBe('1');
	});
	it('keeps the old zip and moves nothing when the rewrite fails', async () => {
		await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
		mem.set(BACKED_UP_KEY, '1');
		seedLegacy();
		const r = await moveDecksIntoVault({ pack: async () => { throw new Error('out of memory'); } });
		expect(r.stopped).toBe('backup-failed');
		expect(r.cause).toBe('the backup could not be rewritten: out of memory'); // said, not swallowed (#3581)
		expect(await text(BACKUP_PATH)).toBe('zip:slice-2');
		expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(true);
		expect(mem.has(DECK_BACKUP_KEY)).toBe(false);
	});
	it('keeps the old zip when the vault stores the new one wrong, and the move stops', async () => {
		await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
		seedLegacy();
		const realRead = vault.read.bind(vault);
		vault.read = async (p: string) => (p.endsWith('.tmp') ? new Blob(['torn']) : realRead(p));
		const r = await moveDecksIntoVault({ pack: pack('today') });
		vault.read = realRead;
		expect(r.stopped).toBe('backup-failed');
		expect(r.cause).toBe('the backup could not be rewritten: the vault stored a different backup');
		expect(await text(BACKUP_PATH)).toBe('zip:slice-2');
		expect(await exists(`${BACKUP_PATH}.tmp`)).toBe(false);
	});
	it('stops, and writes no mark, when the backup folder cannot be listed (C5)', async () => {
		mem.set(BACKED_UP_KEY, '1');
		seedLegacy();
		const realList = vault.list.bind(vault);
		vault.list = (async (p: string, o?: never) => (p === '.feybon/backups' ? Promise.reject(new Error('io')) : realList(p, o))) as never;
		const r = await moveDecksIntoVault({ pack: pack('today') });
		vault.list = realList;
		expect(r.stopped).toBe('backup-failed');
		expect(r.cause).toBe('the backup folder could not be listed: io');
		expect(mem.has(DECK_BACKUP_KEY)).toBe(false);
		expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(true);
	});
	it('a refresh that keeps failing stops after the attempt cap instead of packing on every start (C5)', async () => {
		await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
		seedLegacy();
		const fail = async () => {
			throw new Error('out of memory');
		};
		const stops = [];
		for (let i = 0; i < 4; i++) stops.push((await moveDecksIntoVault({ pack: fail })).stopped);
		expect(stops).toEqual(['backup-failed', 'backup-failed', 'backup-failed', 'gave-up']);
	});
	it('three visits closed while the backup packs do not switch the move off: a closed page is not a dead one', async () => {
		// Measured on the real build (storage-bench `everything`, 58 MB of photos): the refresh packs the whole workspace,
		// three reloads inside that window counted as three deaths, and the 40 decks stayed in localStorage for good.
		const page = new EventTarget();
		const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown };
		Object.assign(g, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page) });
		let cut: (e: Error) => void = () => {};
		let move: Promise<unknown> = Promise.resolve();
		try {
			await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
			seedLegacy();
			for (let visit = 0; visit < MAX_DEAD_ATTEMPTS; visit++) {
				let packing!: () => void;
				const started = new Promise<void>((r) => {
					packing = r;
				});
				move = moveDecksIntoVault({
					pack: () => {
						packing();
						return new Promise<Blob>((_, no) => {
							cut = no;
						});
					},
				});
				await started;
				expect(mem.get('feybon-deck-move-attempt')).toBe('1'); // counted while it runs, so a crash still counts
				page.dispatchEvent(new Event('pagehide')); // the person reloads
				expect(mem.has('feybon-deck-move-attempt')).toBe(false);
				cut(new Error('the page went away')); // stands in for the page's end: frees the lock for the next visit
				await move;
				reload();
			}
			expect(await moveDecksIntoVault({ pack: pack('today') })).toMatchObject({ backup: 'rewritten', moved: 2 });
			expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false);
		} finally {
			cut(new Error('test over')); // a failed assertion must not leave the lock held for the next test
			await move;
			delete g.addEventListener;
			delete g.removeEventListener;
		}
	});
	it('a refresh that failed stays counted when the page closes later: the listener ends with the attempt (C5)', async () => {
		const page = new EventTarget();
		const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown };
		Object.assign(g, { addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page) });
		try {
			await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
			seedLegacy();
			const fail = async () => {
				throw new Error('out of memory');
			};
			expect((await moveDecksIntoVault({ pack: fail })).stopped).toBe('backup-failed');
			expect(mem.get('feybon-deck-move-attempt')).toBe('1');
			page.dispatchEvent(new Event('pagehide'));
			expect(mem.get('feybon-deck-move-attempt')).toBe('1');
		} finally {
			delete g.addEventListener;
			delete g.removeEventListener;
		}
	});
	it('writes none when the person deleted the slice 2 backup', async () => {
		mem.set(BACKED_UP_KEY, '1');
		seedLegacy();
		expect(await moveDecksIntoVault({ pack: pack('today') })).toMatchObject({ backup: 'kept', moved: 2 });
		expect(await exists(BACKUP_PATH)).toBe(false);
	});
	it('the rewritten zip still holds a photo slice 2 moved into the vault', async () => {
		const b = Uint8Array.from({ length: 512 }, (_, i) => (i * 7) & 255);
		const media: NewMedia = { kind: 'image', name: 'hero', scope: LIBRARY_SCOPE, blob: new Blob([b], { type: 'image/png' }), mime: 'image/png', bytes: b.length, width: 4, height: 4, sourceName: 'hero.png', original: true };
		const saved = await saveMedia(media, 1);
		expect((await vault.list('Library/Images')).length).toBe(1); // slice 2's shape: the bytes are in the vault
		await vault.write(BACKUP_PATH, new Blob(['zip:slice-2']));
		mem.set(BACKED_UP_KEY, '1');
		seedLegacy();
		// The real packWorkspace. A red run prints the report, whose `cause` names why a backup step failed (#3581).
		const moved = await moveDecksIntoVault();
		expect(moved, JSON.stringify(moved)).toMatchObject({ backup: 'rewritten', moved: 2 });
		const zip = await JZ(await vault.read(BACKUP_PATH));
		const names = Object.keys(zip.files);
		const photo = names.find((n) => n === `media/${saved.name}.png`);
		expect(photo, names.join(' ')).toBeTruthy();
		expect(new Uint8Array(await zip.file(photo as string)!.async('uint8array'))).toEqual(b);
		// And the decks as they were just before the move.
		const all = await Promise.all(names.filter((n) => n.endsWith('.md')).map((n) => zip.file(n)!.async('string')));
		expect(all.some((t) => t.includes('# Alpha'))).toBe(true);
	});
});
const JZ = async (b: Blob) => JSZip.loadAsync(await b.arrayBuffer());

describe('the guard: a save before the shelf has the deck (storage desk must-fix)', () => {
	it('is refused and never shrinks the stored deck', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		reload(); // a new tab: no boot cache for deck-a, the shelf has not read the vault
		mem.delete(BOOT_SRC_LS);
		expect(deckLoaded('deck-a')).toBe(false);
		expect(loadSource('deck-a')).toBeNull();
		// What an autosave of a canonical or empty editor would send.
		expect(saveSource('deck-a', '# Untitled deck\n')).toBe(false);
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		await decksReady();
		expect(deckLoaded('deck-a')).toBe(true);
		await savesOnTopOfDeckA();
	});
	it('the boot deck is loaded from its cache before the vault is read', async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		expect(JSON.parse(mem.get(BOOT_SRC_LS) as string)).toMatchObject({ id: 'deck-a', text: deckA });
		reload();
		expect(deckLoaded('deck-a')).toBe(true);
		expect(loadSource('deck-a')).toBe(deckA);
		expect(deckLoaded('deck-b')).toBe(false);
	});
});

describe('a listed vault deck this shelf lost, named from an older record (studio-deleted:361)', () => {
	it('the list reads the deck again, so the stored name of an older copy heals', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		// The shelf as tab A had it after another tab's Restore: the deck listed, its text gone from this shelf, and the
		// [length, title] record from an older copy ("Bet", one character short), which the length check then has nothing
		// to test against.
		shelfInternals.shelf.delete('deck-b');
		const titles = JSON.parse((mem.get('feybon-studio-list-titles') as string) ?? '{}');
		titles['deck-b'] = [JSON.stringify(deckB).length - 1, 'Bet'];
		mem.set('feybon-studio-list-titles', JSON.stringify(titles));
		shelfInternals.noteShelfDrop('deck-b', 'this test');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const name = () => loadDeckList().find((d) => d.id === 'deck-b')?.title;
		expect(name(), 'until the read lands, the record is all this tab has').toBe('Bet');
		await deckVaultSettled();
		await vi.waitFor(() => expect(name()).toBe('Beta'));
		expect(deckLoaded('deck-b')).toBe(true);
		// The heal says what it healed, once, with the last drop it can name: the drop's cause is still open.
		name();
		await deckVaultSettled();
		const said = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('missing from the shelf'));
		expect(said).toHaveLength(1);
		expect(said[0]).toMatch(/deck deck-b was missing from the shelf; read again \(last drop: this test: /);
		warn.mockRestore();
	});
	it('a lost deck with no file is read once, not on every list load', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		shelfInternals.shelf.delete('deck-b');
		const reads = vi.spyOn(DeckVault.prototype, 'readDeck').mockImplementation(async () => null);
		for (let i = 0; i < 4; i++) {
			loadDeckList();
			await deckVaultSettled();
		}
		expect(reads.mock.calls.filter(([id]) => id === 'deck-b')).toHaveLength(1);
		reads.mockRestore();
	});
});

describe('the page count stored with a vault deck (#4482 review)', () => {
	const entry = (id: string) => JSON.parse((mem.get('feybon-studio-list-titles') as string) ?? '{}')[id];
	it('a count the open deck\'s save stored survives a reload and the boot\'s read of the vault', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await hydrate();
		// 7 is not what deck B makes (1): the label can only come from the stored count.
		expect(saveSource('deck-b', deckB, { pages: 7 })).toBe(true);
		await deckVaultSettled();
		reload();
		await hydrate();
		expect(entry('deck-b')?.[3], 'the hydrate kept the count').toBe(7);
		expect(deckMetaFor('deck-b')).toBe('7 pages');
	});
	it('text from another device of the same length drops the count: the fingerprint, not the length, decides', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await hydrate();
		expect(saveSource('deck-b', deckB, { pages: 7 })).toBe(true);
		await deckVaultSettled();
		// Another device's edit, the same stored length as deck B, and two pages where the stored count says 7.
		const elsewhere = '# Beta\n---\n# Tw\n';
		expect(JSON.stringify(elsewhere).length).toBe(JSON.stringify(deckB).length);
		await vault.write(deckPath('deck-b'), new Blob([elsewhere]));
		reload();
		mem.delete(BOOT_SRC_LS);
		await hydrate();
		expect(entry('deck-b')?.[3], 'the hydrate dropped a count of other text').toBeUndefined();
		expect(deckMetaFor('deck-b')).toBe('2 pages');
	});
	it('a deck the shelf has not read yet is not counted into the list from its stand-in text', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await hydrate();
		const twoPages = `${deckB}\n---\n\n# Second\n`;
		expect(saveSource('deck-b', twoPages)).toBe(true); // no count: an older build's save, or one from outside the open deck
		await deckVaultSettled();
		reload();
		mem.delete(BOOT_SRC_LS);
		expect(deckLoaded('deck-b')).toBe(false);
		deckMetaFor('deck-b');
		expect(entry('deck-b')?.[3], 'no count written for text the shelf does not hold').toBeUndefined();
		await hydrate();
		expect(deckMetaFor('deck-b')).toBe('2 pages');
		expect(entry('deck-b')?.[3]).toBe(2);
	});
});

describe('a damaged deck at boot, with the startup scan left for later (#3644, storage desk)', () => {
	it('is refused, never shown empty, and its stored text is not written over', async () => {
		const blobs = memoryBlobs();
		const index = memoryIndex();
		vault = await openMemoryVault({ blobs, index });
		pinStudioVault(vault as never);
		reload();
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		// Storage loses half of deck-a's file after the move.
		const entry = (await vault.list('Decks')).find((e) => e.path === deckPath('deck-a'));
		const sha = entry?.sha256 ?? '';
		const stored = blobs.raw.get(sha) as Uint8Array;
		blobs.raw.set(sha, stored.slice(0, 5));
		// The next start opens as the Studio does: the scan has not run when the shelf first reads the deck.
		vault = await openMemoryVault({ blobs, index, scan: 'later' });
		pinStudioVault(vault as never);
		reload();
		mem.delete(BOOT_SRC_LS);
		await decksReady();
		expect(deckLoaded('deck-a')).toBe(false);
		expect(loadSource('deck-a')).toBeNull();
		expect(saveSource('deck-a', '# Untitled deck\n')).toBe(false);
		await deckVaultSettled();
		await expect(vault.read(deckPath('deck-a'))).rejects.toMatchObject({ code: 'damaged' });
		expect(blobs.raw.get(sha)).toEqual(stored.slice(0, 5));
		// The deck keeps its vault mark, so it is not dropped from the shelf as deleted.
		expect(JSON.parse(mem.get(INDEX) as string).find((e: { id: string }) => e.id === 'deck-a')).toMatchObject({ vault: true });
		// The intact deck loads as usual.
		expect(loadSource('deck-b')).toBe(deckB);
	});
});

describe('load order (the red team\'s finding 1)', () => {
	it('a fresh tab keeps an edit that is only in a pending file, which lists before updates/', async () => {
		let t = 0;
		const a = new DeckVault({ vault, slot: 0, now: () => t });
		await a.save('d', '', 'one');
		t = 61_000;
		await a.save('d', 'one', 'one\ntwo'); // promoted to updates/
		t = 62_000;
		await a.save('d', 'one\ntwo', 'one\ntwo\nthree'); // only in pending/
		const b = new DeckVault({ vault, slot: 1 });
		expect((await b.save('d', 'one\ntwo\nthree', 'one\ntwo\nthree\nfrom B')).merged).toBe('one\ntwo\nthree\nfrom B');
	});
	it('twelve promotions and a reload into the same slot lose nothing, and a third tab reads it all', async () => {
		for (let i = 0; i < 8; i++) await vault.nextSeq(); // other decks' promotions use up seq 1–8
		let t = 0;
		const tab = new DeckVault({ vault, slot: 0, now: () => t });
		let cur = '';
		for (let k = 0; k < 12; k++) {
			const next = `${cur}minute ${k}\n`;
			await tab.save('d', cur, next);
			cur = next;
			t += 61_000;
		}
		await tab.promoteAll();
		const again = new DeckVault({ vault, slot: 0, now: () => t });
		const { merged } = await again.save('d', cur, `${cur}after reload\n`);
		expect(merged).toBe(`${cur}after reload\n`);
		const third = new DeckVault({ vault, slot: 2, now: () => t });
		expect((await third.save('d', merged, merged)).merged).toBe(merged);
		expect(await text(deckPath('d'))).toBe(merged);
	});
});

/** One turn of the event loop: the shelf module is already loaded, so the store's hand-off to it has run. */
async function handOff(): Promise<void> {
	await new Promise((r) => setTimeout(r, 0)); // flaky-ok: waits for a hand-off, not for a time
}
/** The decks moved into the vault, on deck A: returns the vault's own write, for a test that stubs it. */
async function vaultOnDeckA(ready?: () => void): Promise<VaultHandle['write']> {
	seedLegacy();
	saveActiveDeck('deck-a', 0);
	await moveDecksIntoVault({ pack: pack('x') });
	await decksReady();
	ready?.();
	return vault.write.bind(vault);
}
/** What pages have recorded of `id` that the vault may not hold: the keys of their entries. */
const recorded = (id: string) => [...mem.keys()].filter((k) => /^feybon-studio-(typed|early)-/.test(k) && k.endsWith(`-${id}`));
/** Deck A typed into, then a switch to B while A's save hangs, with the vault writing again: the edit is in a record. */
async function keptBySwitch(beforeEdit?: () => void): Promise<void> {
	const realWrite = await vaultOnDeckA(beforeEdit);
	vault.write = (() => new Promise(() => {})) as never;
	saveSource('deck-a', `${deckA}- typed, then switched\n`, { fromShell: true });
	saveActiveDeck('deck-b', 0);
	expect(recorded('deck-a')).toHaveLength(1); // at once: the page may be stopped here
	vault.write = realWrite;
}

describe('the boot cache after a cut-off save', () => {
	it('does not bring back a line deleted after switching back to the deck, when a reload cuts both saves off', async () => {
		await keptBySwitch(); // A's save still hangs, so the next one queues behind it
		saveActiveDeck('deck-a', 0); // back to deck A, where the person deletes the line again
		saveSource('deck-a', deckA, { fromShell: true });
		await expect.poll(() => JSON.parse(mem.get(BOOT_SRC_LS) as string).text).toBe(deckA);
		await handOff(); // the cache on deck A holds the newer text, and this tab's copy of A takes it
		const cache = mem.get(BOOT_SRC_LS) as string;
		reload();
		mem.set(BOOT_SRC_LS, cache);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(deckA);
	});
	it('replays the switch save when an earlier save lands and a reload cuts the switch save off', async () => {
		const realWrite = await vaultOnDeckA();
		const s0 = `${deckA}- first\n`;
		const s1 = `${s0}- second\n`;
		let sawS0 = false;
		let cut = false;
		let started!: () => void;
		const began = new Promise<void>((r) => {
			started = r;
		});
		vault.write = (async (p: string, d: unknown, m: never) => {
			started();
			if (cut) return new Promise(() => {});
			if (sawS0) cut = true; // save 0 lands (deck.md, then its head), and every write after hangs
			if (p === deckPath('deck-a') && (typeof d === 'string' ? d : await new Response(d as Blob).text()) === s0) sawS0 = true;
			return realWrite(p, d as never, m);
		}) as never;
		saveSource('deck-a', s0, { fromShell: true }); // a debounced save already out
		await began; // so the next save queues behind it rather than riding with it
		saveSource('deck-a', s1, { fromShell: true }); // the switch's flush
		saveActiveDeck('deck-b', 0);
		await expect.poll(() => cut).toBe(true);
		await expect.poll(async () => await text(deckPath('deck-a'))).toBe(s0);
		expect(recorded('deck-a')).toHaveLength(1);
		vault.write = realWrite;
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(s1);
	});
	it('keeps the copy after a switch back while its save is in flight, so another tab rewriting the boot cache loses nothing', async () => {
		await keptBySwitch(); // A's save still hangs
		saveActiveDeck('deck-a', 0); // back to deck A: the boot cache holds the edit
		await handOff();
		mem.set(BOOT_SRC_LS, JSON.stringify({ id: 'deck-b', text: deckB })); // a second tab, on deck B, rewrites the shared cache
		reload(); // this tab reloads before its save lands
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- typed, then switched\n`);
	});
	it('does not replay a copy over another tab edit that an earlier save merged in', async () => {
		await vaultOnDeckA();
		const dv = (await (await import('./deck-shelf-io')).shelfEngine()) as DeckVault;
		const realLand = dv.land.bind(dv);
		let release!: () => void;
		const gate = new Promise<void>((r) => {
			release = r;
		});
		let calls = 0;
		dv.land = (async (id: string) => {
			calls++;
			if (calls > 1) return new Promise(() => {}); // the switch's save: cut off by the reload
			await gate;
			return realLand(id);
		}) as never;
		saveSource('deck-a', `${deckA}- first\n`, { fromShell: true });
		await handOff(); // the first save is out, so the second queues behind it rather than taking its place
		saveSource('deck-a', `${deckA}- first\n- second\n`, { fromShell: true });
		saveActiveDeck('deck-b', 0);
		expect(recorded('deck-a')).toHaveLength(1);
		await new DeckVault({ vault, slot: 7 }).save('deck-a', deckA, `- X\n${deckA}`); // another tab's edit lands first
		release();
		await expect.poll(() => calls).toBe(2); // the first save has landed, merged with the other tab's edit
		dv.land = realLand as never;
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toContain('- X\n');
	});
	it('saves the cached text again when the vault still holds its base', async () => {
		// The vault write never runs: the tab closes first.
		const realWrite = await vaultOnDeckA();
		let cut = true;
		let reached!: () => void;
		const writeReached = new Promise<void>((r) => {
			reached = r;
		});
		vault.write = ((p: string, d: never, m: never) => {
			if (!cut) return realWrite(p, d, m);
			reached();
			return new Promise(() => {});
		}) as never;
		saveSource('deck-a', `${deckA}- typed, then closed\n`, { fromShell: true });
		const cached = mem.get(BOOT_SRC_LS) as string;
		await writeReached; // the queued write reaches the hung vault: the tab closes on it
		cut = false;
		expect(await text(deckPath('deck-a'))).toBe(deckA); // really cut off (the red team found it was not)
		vault.write = realWrite;
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- typed, then closed\n`);
		expect(loadSource('deck-a')).toBe(`${deckA}- typed, then closed\n`);
	});
	it('keeps an edit to a deck the person switched away from when a reload cuts its save off (studio-watch, 4219 p1)', async () => {
		const realWrite = await vaultOnDeckA();
		let reached!: () => void;
		const writeReached = new Promise<void>((r) => {
			reached = r;
		});
		vault.write = (() => {
			reached();
			return new Promise(() => {}); // the tab closes before the vault answers
		}) as never;
		// The switch flushes deck A's unsaved edit, then deck B becomes the boot deck while A's write is in flight.
		saveSource('deck-a', `${deckA}- typed, then switched\n`, { fromShell: true });
		saveActiveDeck('deck-b', 0);
		await writeReached;
		expect(JSON.parse(mem.get(BOOT_SRC_LS) as string).id).toBe('deck-b');
		expect(recorded('deck-a')).toHaveLength(1);
		vault.write = realWrite;
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- typed, then switched\n`);
		expect(loadSource('deck-a')).toBe(`${deckA}- typed, then switched\n`);
		// Deck B was never touched.
		expect(await text(deckPath('deck-b'))).toBe(deckB);
	});
	it('leaves an older version\'s kept copy alone while the tab that kept it lives (its own save is landing), and replays it once that tab is gone', async () => {
		await vaultOnDeckA();
		// The copy names its tab's lock, and that tab still holds it: a second tab opening now must not save it too.
		mem.set(UNSAVED_LS, JSON.stringify({ 'deck-a': { text: `${deckA}- kept by a live tab\n`, base: shelfInternals.fnv(deckA), by: 'feybon-tab-alive' } }));
		const nav = globalThis.navigator as unknown as { locks?: unknown };
		const had = nav.locks;
		Object.defineProperty(globalThis.navigator, 'locks', { value: { query: async () => ({ held: [{ name: 'feybon-tab-alive' }] }) }, configurable: true });
		try {
			reload();
			await decksReady();
			await deckVaultSettled();
			expect(await text(deckPath('deck-a'))).toBe(deckA);
			expect(JSON.parse(mem.get(UNSAVED_LS) as string)['deck-a'].text).toBe(`${deckA}- kept by a live tab\n`);
		} finally {
			Object.defineProperty(globalThis.navigator, 'locks', { value: had, configurable: true });
		}
		// That tab closed without its save landing: the next start replays the copy.
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- kept by a live tab\n`);
		expect(mem.get(UNSAVED_LS)).toBeUndefined();
	});
	it('drops an older version\'s kept copy the vault has moved past, and a save that landed leaves none behind', async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		saveSource('deck-a', `${deckA}- landed\n`, { fromShell: true });
		saveActiveDeck('deck-b', 0);
		await deckVaultSettled();
		expect(mem.get(UNSAVED_LS)).toBeUndefined();
		// A copy whose base is not the vault's text (another tab saved since): the vault's text stands.
		mem.set(UNSAVED_LS, JSON.stringify({ 'deck-a': { text: `${deckA}- stale\n`, base: 'not-the-vault' } }));
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- landed\n`);
		expect(mem.get(UNSAVED_LS)).toBeUndefined();
	});
	it('saves a closed tab\'s record when the boot cache names the same deck without its edit (another tab sits on that deck)', async () => {
		let cacheA = ''; // what a second tab on deck A writes: the vault's text as its base
		await keptBySwitch(() => {
			cacheA = mem.get(BOOT_SRC_LS) as string;
		});
		reload(); // the first tab is gone; the second, on deck A, rewrote the boot cache first
		mem.set(BOOT_SRC_LS, cacheA);
		mem.set('feybon-studio-active-deck', JSON.stringify({ deckId: 'deck-a', slideIndex: 1 }));
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- typed, then switched\n`);
	});
	it('does not bring back a line the person deleted after a failed save left a record', async () => {
		const realWrite = await vaultOnDeckA();
		vault.write = (() => Promise.reject(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }))) as never;
		saveSource('deck-a', `${deckA}- typed\n`, { fromShell: true });
		saveActiveDeck('deck-b', 0);
		await deckVaultSettled();
		expect(recorded('deck-a')).toHaveLength(1);
		vault.write = realWrite;
		// Back on deck A, the person deletes the line: every save lands, and the vault holds the first text again.
		saveActiveDeck('deck-a', 0);
		saveSource('deck-a', `${deckA}- typed\n- more\n`, { fromShell: true });
		await deckVaultSettled();
		saveSource('deck-a', deckA, { fromShell: true });
		await deckVaultSettled();
		expect(recorded('deck-a')).toEqual([]);
		saveActiveDeck('deck-b', 0);
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(deckA);
	});
	it('keeps a record through a boot that cannot read its deck', async () => {
		await keptBySwitch();
		reload();
		const realRead = vault.read.bind(vault);
		vault.read = ((p: string, ...r: never[]) =>
			p === deckPath('deck-a') ? Promise.reject(new Error('transient')) : (realRead as (...a: unknown[]) => unknown)(p, ...r)) as never;
		await decksReady();
		await deckVaultSettled();
		vault.read = realRead;
		expect(recorded('deck-a')).toHaveLength(1);
		reload();
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- typed, then switched\n`);
	});
	it('keeps the cut-off edit when the person types before the vault is read (the red team\'s finding 2)', async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		const realWrite = vault.write.bind(vault);
		let cut = true;
		let reached!: () => void;
		const writeReached = new Promise<void>((r) => {
			reached = r;
		});
		vault.write = ((p: string, d: never, m: never) => {
			if (!cut) return realWrite(p, d, m);
			reached();
			return new Promise(() => {});
		}) as never;
		saveSource('deck-a', `${deckA}- typed, then closed\n`, { fromShell: true });
		const cached = mem.get(BOOT_SRC_LS) as string;
		await writeReached;
		cut = false;
		vault.write = realWrite;
		reload();
		mem.set(BOOT_SRC_LS, cached);
		const shown = loadSource('deck-a') as string;
		expect(shown).toBe(`${deckA}- typed, then closed\n`);
		saveSource('deck-a', `${shown}- and more\n`, { fromShell: true }); // before decksReady
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- typed, then closed\n- and more\n`);
	});
	it("never lets a stale tab's cut-off save delete another tab's newer save (the iPhone journey probe, #4232)", async () => {
		// Tab A and tab B share one vault; A hears B's saves on the vault's channel, as two browser tabs do.
		const blobs = memoryBlobs();
		const index = memoryIndex();
		const locks = memoryLocks();
		const name = `deck-two-tabs-${++channels}`;
		vault = await openMemoryVault({ blobs, index, locks, channel: new BroadcastChannel(name) });
		const vaultB = await openMemoryVault({ blobs, index, locks, channel: new BroadcastChannel(name) });
		pinStudioVault(vault as never);
		reload();
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		// A's editor is open but does not take the merge (it is in the background, or typing): its text stays as it was.
		const heard: string[] = [];
		const stop = onDeckMerged((e) => heard.push(e.text));
		const fromB = `${deckA}- typed in tab B\n`;
		await new DeckVault({ vault: vaultB, slot: 7 }).save('deck-a', deckA, fromB);
		await vi.waitFor(() => expect(heard).toContain(fromB));
		stop();
		// A saves the text its editor still shows (the flush as the page hides), and the reload cuts that save off.
		const cached = await cutOffSave('deck-a', deckA);
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		expect(loadSource('deck-a')).toContain('- typed in tab B');
		expect(await text(deckPath('deck-a'))).toContain('- typed in tab B');
	});
	it('replays a cut-off save made after an earlier save landed', async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		const first = `${deckA}- landed\n`;
		saveSource('deck-a', first, { fromShell: true });
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(first);
		const cached = await cutOffSave('deck-a', `${first}- cut off\n`);
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${first}- cut off\n`);
	});
	it("replays a cut-off save after a reload that found an earlier save had landed (the reviewer's F1)", async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		const s1 = `${deckA}- landed before the page died\n`;
		saveSource('deck-a', s1, { fromShell: true });
		// The cache as the save was queued: the page dies after the vault took the save, before the cache said so.
		const beforeLanding = mem.get(BOOT_SRC_LS) as string;
		await deckVaultSettled();
		reload();
		mem.set(BOOT_SRC_LS, beforeLanding);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(s1);
		// The vault holds what the cache held: nothing is unconfirmed now, so the next cut-off save replays.
		const cached = await cutOffSave('deck-a', `${s1}- typed after the reload\n`);
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${s1}- typed after the reload\n`);
	});
	it("replays a cut-off save queued behind one that landed (the reviewer's F2)", async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		const s1 = `${deckA}- first save\n`;
		const s2 = `${s1}- second save, cut off\n`;
		// The second save's writes hang (the reload cuts it off); the first one's go through.
		const hung = hangWrites((d) => (typeof d === 'string' ? d : d instanceof Uint8Array ? new TextDecoder().decode(d) : '').includes('second save'));
		saveSource('deck-a', s1, { fromShell: true });
		await hung.began; // a save queued before the first one starts would ride with it
		saveSource('deck-a', s2, { fromShell: true }); // queued behind the first, before it lands
		await hung.reached;
		const cached = mem.get(BOOT_SRC_LS) as string;
		hung.restore();
		expect(await text(deckPath('deck-a'))).toBe(s1);
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(s2);
	});
	it('does not replay a save that had landed after all, when another tab saved since', async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		const typed = deckA.replace('- one\n', '- typed in tab A\n- one\n');
		saveSource('deck-a', typed, { fromShell: true });
		// The cache as the page hid, before the save landed: its base names the text the edit was built on.
		const cached = mem.get(BOOT_SRC_LS) as string;
		await deckVaultSettled();
		await new DeckVault({ vault, slot: 7 }).save('deck-a', typed, `${typed}- typed in tab B\n`);
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		const stored = await text(deckPath('deck-a'));
		expect(stored).toBe(`${typed}- typed in tab B\n`);
		expect(stored.split('- typed in tab A').length).toBe(2);
		expect(loadSource('deck-a')).toBe(stored);
	});
	it("lets the vault win when another tab saved after the cache's base", async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		const stale = mem.get(BOOT_SRC_LS) as string;
		await new DeckVault({ vault, slot: 7 }).save('deck-a', deckA, `${deckA}- from another tab\n`);
		reload();
		mem.set(BOOT_SRC_LS, stale);
		await decksReady();
		expect(loadSource('deck-a')).toBe(`${deckA}- from another tab\n`);
	});
});

describe('carried item 2b against main\'s storage', () => {
	// 2b: a cut-off save of tab A is lost when tab B saves the same deck before A reopens (the test just above).
	// main keeps decks in one localStorage key per deck and no tab hears another's deck save, so the last save wins.
	// The local direction is that storage, and the e2e suite's pin.
	it('on main\'s storage, tab B\'s later save replaces tab A\'s edit even when A\'s save was not cut off', () => {
		mem.set(DECK_DIRECTION_KEY, 'local');
		seedLegacy();
		const opened = loadSource('deck-a') as string; // both tabs open the deck
		saveSource('deck-a', `${opened}- from tab A\n`, { fromShell: true }); // A's save lands in full
		saveSource('deck-a', `${opened}- from tab B\n`, { fromShell: true }); // B never saw A's text
		expect(loadSource('deck-a')).toBe(`${opened}- from tab B\n`);
	});
	it('a pre-slice-3 tab that writes the old key after the move wins the next read, and the next move takes it in', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false);
		// A tab still running the old code saves the text it holds, into the key it knows: main's last-save-wins.
		mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(`${deckA}- from an old tab\n`));
		reload();
		await decksReady();
		expect(loadSource('deck-a')).toBe(`${deckA}- from an old tab\n`);
		expect(await moveDecksIntoVault({ pack: pack('y') })).toMatchObject({ moved: 1 });
		await deckVaultSettled();
		expect(mem.has(SRC_PREFIX + 'deck-a')).toBe(false);
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- from an old tab\n`);
	});
	it('in the vault, the same two saves merge, so A\'s edit is lost only when its save was cut off (2b)', async () => {
		const a = new DeckVault({ vault, slot: 0 });
		const b = new DeckVault({ vault, slot: 1 });
		await a.save('d', '', deckA);
		await a.save('d', deckA, `${deckA}- from tab A\n`);
		const { merged } = await b.save('d', deckA, `${deckA}- from tab B\n`);
		expect(merged).toContain('- from tab A');
		expect(merged).toContain('- from tab B');
	});
});

describe('history that sync can merge (the inversion review)', () => {
	it('two devices with the same deck text write the same base, and merging them does not double it', async () => {
		const other = await openMemoryVault();
		const here = new DeckVault({ vault, slot: 0 });
		const there = new DeckVault({ vault: other, slot: 0 });
		await here.moveIn('welcome', '# Hi\n- one\n');
		await there.moveIn('welcome', '# Hi\n- one\n');
		const baseOf = async (v: VaultHandle) => (await v.list('.feybon/decks/welcome')).find((e) => e.path.includes('/base-'));
		const [b1, b2] = [await baseOf(vault), await baseOf(other)];
		expect(b1?.path).toBe(b2?.path);
		expect(b1?.sha256).toBe(b2?.sha256);
		// A new deck's first save gets a content-keyed base too.
		await here.save('n', '', '# N\n');
		expect((await vault.list('.feybon/decks/n')).some((e) => e.path.includes('/base-'))).toBe(true);
	});
	it('a move over a deck that already has update files but no base does not double its text', async () => {
		const a = new DeckVault({ vault, slot: 0 });
		await a.save('d', '', '# N\n\n- vault text\n');
		for (const e of await vault.list('.feybon/decks/d')) if (e.path.includes('/base-')) await vault.remove(e.path); // a deck from before bases
		await a.save('d', '# N\n\n- vault text\n', '# N\n\n- vault text\n- more\n');
		const back = await new DeckVault({ vault, slot: 1 }).moveIn('d', '# N\n\n- vault text\n- old tab\n');
		expect(back).toBe('# N\n\n- vault text\n- old tab\n');
	});
	it('a save to a deck whose files went (another device deleted it while it was open here) keeps the whole text (S6c)', async () => {
		const a = new DeckVault({ vault, slot: 0 });
		await a.save('d', '', '# N\n\n- one\n- two\n');
		await a.syncRemove('d'); // sync heard the other device's delete
		// The editor still shows the deck and saves what the person typed since: the whole text comes back, not only the
		// typed line, which a three-way merge from the old text onto an empty doc would leave.
		await a.save('d', '# N\n\n- one\n- two\n', '# N\n\n- one\n- two\n- typed after\n');
		expect(await a.readDeck('d')).toBe('# N\n\n- one\n- two\n- typed after\n');
		expect(await new DeckVault({ vault, slot: 1 }).fullText('d')).toBe('# N\n\n- one\n- two\n- typed after\n');
	});
	it('a tab that stops between the stamp and deck.md leaves a deck.md the stamp knows: no line doubled or dropped (S6c)', async () => {
		// The tab stops after the first of its two readable writes (deck.md and the stamp), whichever goes first.
		let left = Number.POSITIVE_INFINITY;
		const v = new Proxy(vault, {
			get(t, k, r) {
				const f = Reflect.get(t, k, r);
				if (k === 'write')
					return (path: string, ...rest: unknown[]) => {
						if ((path === deckPath('d') || path.endsWith('/head.json')) && --left < 0) return Promise.reject(new Error('the tab closed'));
						return (f as (...a: unknown[]) => unknown).call(t, path, ...rest);
					};
				return typeof f === 'function' ? f.bind(t) : f;
			},
		}) as VaultHandle;
		const one = new DeckVault({ vault: v, slot: 0 });
		await one.save('d', '', '# D\n\n- one\n');
		left = 1;
		await expect(one.save('d', '# D\n\n- one\n', '# D\n\n- one\n- two\n')).rejects.toThrow('the tab closed');
		// A second tab adds a line and stops at its first readable write: the doc moves past deck.md.
		left = 0;
		const two = new DeckVault({ vault: v, slot: 1 });
		await expect(two.save('d', '# D\n\n- one\n- two\n', '# D\n\n- one\n- two\n- three\n')).rejects.toThrow('the tab closed');
		left = Number.POSITIVE_INFINITY;
		// A third tab opens the deck: deck.md and its stamp disagree, and the stamp must still know deck.md, or deck.md reads
		// as an edit made outside Feybon and its last line is adopted a second time.
		const three = new DeckVault({ vault, slot: 2 });
		expect(await three.fullText('d')).toBe('# D\n\n- one\n- two\n- three\n');
		await three.save('d', '# D\n\n- one\n- two\n- three\n', '# D\n\n- one\n- two\n- three\n- four\n');
		expect(await three.readDeck('d')).toBe('# D\n\n- one\n- two\n- three\n- four\n');
	});
	it('reads a deck.md with CRLF and a BOM as LF text with no BOM', async () => {
		await vault.write(deckPath('w'), '\uFEFF# W\r\n- one\r\n');
		const dv = new DeckVault({ vault, slot: 0 });
		expect(await dv.readDeck('w')).toBe('# W\n- one\n');
		expect((await dv.readAll()).texts.get('w')).toBe('# W\n- one\n');
	});
});

describe('hydration races (the red team\'s findings 3 and 4)', () => {
	it('does not roll the editor back over a save typed right after the first paint', async () => {
		seedLegacy();
		saveActiveDeck('deck-a', 0);
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		reload();
		const heard: string[] = [];
		const stop = onDeckMerged((e) => heard.push(e.text));
		const typed = `${deckA}- typed right after paint\n`;
		saveSource('deck-a', typed, { fromShell: true });
		await decksReady();
		await deckVaultSettled();
		stop();
		expect(heard.every((t) => t.includes('typed right after paint'))).toBe(true);
		expect(loadSource('deck-a')).toBe(typed);
		expect(await text(deckPath('deck-a'))).toBe(typed);
	});
	it('keeps the vault mark of a deck saved while the vault is being read', async () => {
		mem.set(INDEX, JSON.stringify([{ id: 'deck-n', title: 'N', builtin: false }]));
		const realList = vault.list.bind(vault);
		let fired = false;
		vault.list = (async (p: string, o?: never) => {
			if (p === 'Decks' && !fired) {
				fired = true;
				saveSource('deck-n', '# N real text\n');
			}
			return realList(p, o);
		}) as never;
		await decksReady();
		await deckVaultSettled();
		vault.list = realList;
		expect(JSON.parse(mem.get(INDEX) as string).find((e: { id: string }) => e.id === 'deck-n')?.vault).toBe(true);
		expect(loadSource('deck-n')).toBe('# N real text\n');
	});
});

describe('a delete before the shelf has read the vault (the checker\'s C3)', () => {
	it('removes the vault files, and the deck does not come back on the next read', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		reload();
		mem.delete(BOOT_SRC_LS);
		const { deleteDeck } = await import('./studio-store');
		deleteDeck('deck-b'); // before decksReady
		await deckVaultSettled();
		expect(await vault.list('Decks').then((l) => l.map((e) => e.path))).not.toContain(deckPath('deck-b'));
		reload();
		await decksReady();
		expect(JSON.parse(mem.get(INDEX) as string).some((e: { id: string }) => e.id === 'deck-b')).toBe(false);
	});
});

describe('Undo of a delete that another device deleted meanwhile (#4203 review, P2)', () => {
	/** The deck's history: its doc files, by path and bytes. head.json is left out: a save after the Undo rewrites it. */
	const historyOf = async (id: string) =>
		(await vault.list(`.feybon/decks/${id}`, { recursive: true })).filter((e) => !e.path.endsWith('/head.json')).map((e) => `${e.path} ${e.sha256}`);
	async function staged() {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		const before = await historyOf('deck-a');
		expect(before.some((f) => /base-[0-9a-f]{64}\.yjs /.test(f))).toBe(true);
		saveCheckpoint('deck-a', deckA, 'Before the trip', 1);
		expect(stageDeckDelete('deck-a')).toBe(true); // the Undo toast is up
		// Another device deleted the deck: sync's pull removes its files to the vault's Trash, through the hook the engine
		// calls (`syncHooks().remove`, DeckVault.syncRemove), while this tab still holds it staged.
		const dv = (await shelfEngine()) as DeckVault;
		await dv.syncHooks().remove('deck-a');
		expect(await exists(deckPath('deck-a'))).toBe(false);
		return { before, dv };
	}
	/** deck-a with an edit promoted to an update file, staged for delete, removed by sync; the update file's bytes are
	 *  damaged, so its restore is refused after deck.md and the base came back. The caller puts `realRestore` back. */
	async function stagedWithDamagedUpdate() {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		expect(saveSource('deck-a', `${deckA}- upd\n`)).toBe(true);
		await deckVaultSettled();
		const dv = (await shelfEngine()) as DeckVault;
		await dv.promoteAll(); // the edit becomes an update file, as a save does after 4 s
		expect((await vault.list('.feybon/decks/deck-a', { recursive: true })).some((e) => e.path.includes('/updates/'))).toBe(true);
		stageDeckDelete('deck-a');
		await dv.syncHooks().remove('deck-a');
		const realRestore = vault.restore.bind(vault);
		vault.restore = (async (p: string) => {
			if (p.includes('/updates/')) throw Object.assign(new Error('vault: the bytes are missing'), { code: 'damaged' });
			return realRestore(p);
		}) as never;
		return { dv, realRestore };
	}
	it('brings the deck back from the Trash with its history, even when a save follows at once', async () => {
		const { before, dv } = await staged();
		expect(restoreDeckDelete('deck-a')).toBe(true);
		// Typed right after the Undo: it must land on the restored history, never as a new deck over it.
		expect(saveSource('deck-a', `${deckA}- three\n`)).toBe(true);
		await deckVaultSettled();
		await deckUndoSettled('deck-a');
		const after = await historyOf('deck-a');
		for (const f of before) expect(after).toContain(f); // the old base and updates, byte for byte
		expect(await dv.trashed('deck-a')).toEqual([]); // nothing of it left in Deleted
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- three\n`);
		expect(await deckUndoSettled('deck-a')).toBe('restored');
		expect(noticeTexts()).toEqual([]); // nothing to say: everything came back
		// The Studio's Version history lives apart from the vault files, and the race never touched it.
		expect(loadCheckpoints('deck-a').map((c) => c.label)).toEqual(['Before the trip']);
	});
	it('says what it could not bring back when the Trash no longer holds the files, and keeps this browser\'s copy', async () => {
		const { dv } = await staged();
		await vault.purge({ paths: await dv.trashed('deck-a') }); // emptied, or past its 7 days
		expect(restoreDeckDelete('deck-a')).toBe(true);
		await deckVaultSettled();
		expect(await deckUndoSettled('deck-a')).toBe('lost');
		expect(noticeTexts()).toEqual(['“Alpha” is back as a new copy.']);
		// Written back with no edit, so it survives a reload and syncs again (the checker's M1).
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		reload();
		await decksReady();
		await savesOnTopOfDeckA();
	});
	it('a restore that stops partway on a damaged update loses no line: the deck is written whole from this copy', async () => {
		const { dv, realRestore } = await stagedWithDamagedUpdate();
		// What other tabs hear: deck.md must never read as removed while the deck is listed (the checker's R3).
		const removed: string[] = [];
		const stop = vault.watch((changes) => {
			for (const c of changes) if (c.op === 'remove') removed.push(c.path);
		});
		try {
			expect(restoreDeckDelete('deck-a')).toBe(true);
			await deckVaultSettled();
			expect(await deckUndoSettled('deck-a')).toBe('lost');
		} finally {
			vault.restore = realRestore;
			stop();
		}
		expect(removed).not.toContain(deckPath('deck-a'));
		expect(removed.length).toBeGreaterThan(0); // the doc files that came back went back to the Trash
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- upd\n`);
		expect(await dv.fullText('deck-a')).toBe(`${deckA}- upd\n`); // the doc holds the line, not only deck.md
		expect(saveSource('deck-a', `${deckA}- upd\n- typed\n`)).toBe(true);
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- upd\n- typed\n`);
	});
	it('a line only this browser holds survives a restore that stopped partway (the checker\'s R4)', async () => {
		const { realRestore } = await stagedWithDamagedUpdate();
		// This browser's copy is ahead of the deck.md that comes back: its last save never reached the vault.
		(shelfInternals.shelf.get('deck-a') as { text: string }).text = `${deckA}- upd\n- extra\n`;
		try {
			expect(restoreDeckDelete('deck-a')).toBe(true);
			await deckVaultSettled();
			expect(await deckUndoSettled('deck-a')).toBe('lost');
		} finally {
			vault.restore = realRestore;
		}
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- upd\n- extra\n`);
		expect(saveSource('deck-a', `${deckA}- upd\n- extra\n- typed\n`)).toBe(true);
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- upd\n- extra\n- typed\n`);
	});
	it('an Undo the moment the removal arrives is not deleted by it: the deck, its text and its Version history stay', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		saveCheckpoint('deck-a', deckA, 'Before the trip', 1);
		stageDeckDelete('deck-a');
		const dv = (await shelfEngine()) as DeckVault;
		await dv.syncHooks().remove('deck-a'); // the shelf's watch starts reading the deck now
		expect(restoreDeckDelete('deck-a')).toBe(true); // before that read settles
		await deckVaultSettled();
		await new Promise((r) => setTimeout(r, 0)); // flaky-ok: lets the watch's read settle, a hand-off, not a time
		expect(JSON.parse(mem.get(INDEX) as string).some((e: { id: string }) => e.id === 'deck-a')).toBe(true);
		expect(loadSource('deck-a')).toBe(deckA);
		expect(loadCheckpoints('deck-a').map((c) => c.label)).toEqual(['Before the trip']);
		expect(await deckUndoSettled('deck-a')).toBe('restored');
	});
	it('its save fails, another device deletes the deck and brings it back: this tab lists it again, and shows what changes there', async () => {
		const [a, b] = await twoVaults('save-failed-back');
		const ids = () => loadDeckList().map((d) => d.id);
		try {
			await new DeckVault({ vault: b, slot: 1 }).save('d', '', deckA);
			pinStudioVault(a as never);
			reload();
			await decksReady();
			expect(ids()).toContain('d');
			const real = a.write.bind(a);
			a.write = (() => Promise.reject(new DOMException('full', 'QuotaExceededError'))) as never;
			saveSource('d', `${deckA}\nNot saved.\n`, { fromShell: true });
			await deckVaultSettled();
			a.write = real;
			await new DeckVault({ vault: b, slot: 1 }).remove('d');
			await expect.poll(ids).not.toContain('d');
			await new DeckVault({ vault: b, slot: 1 }).save('d', '', deckA);
			await expect.poll(ids).toContain('d');
			await deckVaultSettled();
			expect(await (await b.read(deckPath('d'))).text()).toBe(`${deckA}\nNot saved.\n`); // what the failed save left comes back too
			await new DeckVault({ vault: b, slot: 1 }).save('d', `${deckA}\nNot saved.\n`, `${deckA}\nNot saved.\nFrom there.\n`);
			await expect.poll(() => loadSource('d')).toContain('From there.');
		} finally {
			await a.close?.();
			await b.close?.();
		}
	});
	it('a plain Undo, with no delete from elsewhere, changes nothing in the vault', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		const before = await historyOf('deck-a');
		stageDeckDelete('deck-a');
		expect(restoreDeckDelete('deck-a')).toBe(true);
		await deckVaultSettled();
		expect(await deckUndoSettled('deck-a')).toBe('kept');
		expect(await historyOf('deck-a')).toEqual(before);
		expect(noticeTexts()).toEqual([]);
	});
});

describe('saving', () => {
	it('a live session puts a slide back in this browser’s copy, and it is edited at once: it is there once (#4884)', async () => {
		await vaultOnDeckA();
		const back = `${deckA}\n---\n\n# Two\n\nBody two.\n`;
		const edited = back.replace('# Two\n', '# Two\n\nA word more.\n');
		saveSharedCopy('deck-a', back, () => {});
		saveSource('deck-a', edited, { fromShell: true });
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(edited);
	});
	it('its save fails and another tab saves the deck: the slide stays on the screen, and the next save keeps both', async () => {
		const shared = { blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() };
		// The two tabs keep out of each other's way on a deck. Node has no Web Locks, and each engine made its own without them.
		const { request } = memoryLocks();
		vi.stubGlobal('navigator', { locks: { request: (name: string, o: { mode: LockMode }, fn: () => Promise<unknown>) => request(name, o.mode, fn) } });
		const name = `deck-vault-save-failed-${Math.trunc(performance.timeOrigin)}`;
		const a = await openVault({ ...shared, channel: new BroadcastChannel(name) });
		const b = await openVault({ ...shared, channel: new BroadcastChannel(name) });
		const back = `${deckA}\n---\n\n# Two\n\nBody two.\n`;
		const theirs = deckA.replace('- one\n', '- one\n- from another tab\n');
		try {
			await new DeckVault({ vault: b, slot: 1 }).save('d', '', deckA);
			pinStudioVault(a as never);
			reload();
			await decksReady();
			const real = a.write.bind(a);
			a.write = (() => Promise.reject(new DOMException('full', 'QuotaExceededError'))) as never;
			saveActiveDeck('d', 0);
			saveSharedCopy('d', back, () => {});
			await deckVaultSettled();
			a.write = real;
			const heard: string[] = [];
			onDeckMerged(({ text: t }) => heard.push(t));
			await new DeckVault({ vault: b, slot: 1 }).save('d', deckA, theirs);
			await expect.poll(() => heard).toEqual([back.replace('- one\n', '- one\n- from another tab\n')]);
			saveSource('d', `${back}\nMore.\n`, { fromShell: true });
			await deckVaultSettled();
			expect(await (await b.read(deckPath('d'))).text()).toBe(`${back}\nMore.\n`.replace('- one\n', '- one\n- from another tab\n'));
		} finally {
			vi.unstubAllGlobals();
			await a.close?.();
			await b.close?.();
		}
	});
	it('a new deck goes to the vault once the tab knows it has one, and reads back after a reload', async () => {
		mem.set(INDEX, JSON.stringify([{ id: 'n1', title: 'N', builtin: false }]));
		await decksReady();
		expect(saveSource('n1', '# New\n')).toBe(true);
		await deckVaultSettled();
		expect(mem.has(SRC_PREFIX + 'n1')).toBe(false);
		reload();
		await decksReady();
		expect(loadSource('n1')).toBe('# New\n');
	});
	it('a stale tab’s save keeps the other tab’s newer text (three-way, finding 3)', async () => {
		const a = new DeckVault({ vault, slot: 0 });
		const b = new DeckVault({ vault, slot: 1 });
		await a.save('d', '', 'one\ntwo\nthree');
		await a.save('d', 'one\ntwo\nthree', 'one\ntwo\nthree\nfrom A');
		// Tab B still has the text from before A's second save.
		const { merged } = await b.save('d', 'one\ntwo\nthree', 'from B\none\ntwo\nthree');
		expect(merged).toBe('from B\none\ntwo\nthree\nfrom A');
		expect(await text(deckPath('d'))).toBe(merged);
		// Each tab writes only its own pending file.
		const pending = (await vault.list('.feybon/decks/d/pending')).map((e) => e.path);
		expect(pending.length).toBe(2);
	});
	it('an update file a minute at most; the pending file carries the edits in between, and a new tab in the slot adopts it', async () => {
		let t = 0;
		const a = new DeckVault({ vault, slot: 3, now: () => t });
		await a.save('d', '', 'x');
		t = 30_000;
		await a.save('d', 'x', 'x\ny');
		expect(await vault.list('.feybon/decks/d/updates').catch(() => [])).toEqual([]);
		t = 61_000;
		await a.save('d', 'x\ny', 'x\ny\nz');
		expect((await vault.list('.feybon/decks/d/updates')).length).toBe(1);
		await a.save('d', 'x\ny\nz', 'x\ny\nz\nw'); // only in the pending file now
		// The tab closes; the next tab to take slot 3 turns its pending file into an update file and reads it all.
		const next = new DeckVault({ vault, slot: 3, now: () => t });
		const { merged } = await next.save('d', 'x\ny\nz\nw', 'x\ny\nz\nw');
		expect(merged).toBe('x\ny\nz\nw');
		expect((await vault.list('.feybon/decks/d/updates')).length).toBe(2);
		expect((await vault.list('.feybon/decks/d/pending').catch(() => [])).length).toBe(0);
	});
	it('a deck.md edited outside Feybon is adopted on open, not lost and not doubled', async () => {
		const a = new DeckVault({ vault, slot: 0 });
		await a.save('d', '', 'a\nb\nc');
		await vault.write(deckPath('d'), 'a\nB\nc'); // a hand edit, say
		const fresh = new DeckVault({ vault, slot: 1 });
		const { merged } = await fresh.save('d', 'a\nB\nc', 'a\nB\nc\nd');
		expect(merged).toBe('a\nB\nc\nd');
	});
	it('a full disk reaches the notice, and the next save that lands carries the edits the failed one held', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		const heard: string[] = [];
		const stop = onSourceWriteError(({ error }) => heard.push((error as Error).name));
		const realWrite = vault.write.bind(vault);
		vault.write = async () => {
			throw new DOMException('the disk is full', 'QuotaExceededError');
		};
		expect(saveSource('deck-a', `${deckA}- lost?\n`)).toBe(true);
		await deckVaultSettled();
		expect(heard).toEqual(['QuotaExceededError']);
		vault.write = realWrite;
		expect(saveSource('deck-a', `${deckA}- lost?\n- and more\n`)).toBe(true);
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- lost?\n- and more\n`);
		stop();
	});
});

describe('the save queue: one waiting save per deck (#3581, the index-hash diagnostic)', () => {
	/** Deck A in the vault. `saves`: every text written to its deck.md. The first landing stops at its first write, which
	 *  `started` reports, until `release`. */
	async function heldFirstSave(): Promise<{ saves: string[]; started: Promise<void>; release: () => void }> {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		const saves: string[] = [];
		let release!: () => void;
		const gate = new Promise<void>((r) => {
			release = r;
		});
		let first!: () => void;
		const started = new Promise<void>((r) => {
			first = r;
		});
		const real = vault.write.bind(vault);
		let held = false;
		vault.write = (async (p: string, d: never, m: never) => {
			if (!held) {
				held = true;
				first();
				await gate;
			}
			if (p === deckPath('deck-a')) saves.push(d);
			return real(p, d, m);
		}) as never;
		return { saves, started, release };
	}
	afterEach(() => vi.restoreAllMocks());

	it('saves queued behind a slow one land as ONE save of the newest text', async () => {
		const { saves, started, release } = await heldFirstSave();
		const texts = ['- t\n', '- typ\n', '- typed\n', '- typed in\n', '- typed in tab A\n'].map((l) => `${deckA}${l}`);
		saveSource('deck-a', texts[0], { fromShell: true });
		await started; // the first save is running, held
		for (const t of texts.slice(1)) saveSource('deck-a', t, { fromShell: true }); // these four wait behind it
		release();
		await deckVaultSettled();
		expect(saves).toEqual([texts[0], texts[4]]);
		expect(await text(deckPath('deck-a'))).toBe(texts[4]);
		reload();
		await decksReady();
		expect(loadSource('deck-a')).toBe(texts[4]);
	});

	it('a leave flush behind a waiting save: the boot cache holds its text at once, and the very next save carries it', async () => {
		const { saves, started, release } = await heldFirstSave();
		saveActiveDeck('deck-a', 0);
		const s0 = `${deckA}- typed\n`;
		const s1 = `${s0}- typed more\n`;
		const s2 = `${s1}- the last keys, flushed on pagehide\n`;
		saveSource('deck-a', s0, { fromShell: true });
		await started; // running, held
		saveSource('deck-a', s1, { fromShell: true }); // the autosave: waits
		saveSource('deck-a', s2, { fromShell: true }); // the leave flush (flushActiveDeck)
		expect(JSON.parse(mem.get(BOOT_SRC_LS) as string).text).toBe(s2); // synchronous, before any vault write
		release();
		await deckVaultSettled();
		expect(saves).toEqual([s0, s2]);
		expect(await text(deckPath('deck-a'))).toBe(s2);
	});

	it('a save after another tab’s save keeps both edits', async () => {
		const { saves, started, release } = await heldFirstSave();
		saveSource('deck-a', `${deckA}- mine 1\n`, { fromShell: true });
		await started;
		// Another tab saves a line while this tab's two later saves wait.
		await new DeckVault({ vault, slot: 9 }).save('deck-a', deckA, `from B\n${deckA}`);
		saveSource('deck-a', `${deckA}- mine 1\n- mine 2\n`, { fromShell: true });
		saveSource('deck-a', `${deckA}- mine 1\n- mine 2\n- mine 3\n`, { fromShell: true });
		release();
		await deckVaultSettled();
		expect(saves.length).toBe(3); // tab B's, then this tab's two landings
		expect(await text(deckPath('deck-a'))).toBe(`from B\n${deckA}- mine 1\n- mine 2\n- mine 3\n`);
	});

	it('a save of the text the vault already holds writes nothing (another tab’s text, echoed by the editor)', async () => {
		const { saves, release } = await heldFirstSave();
		release();
		const next = `${deckA}- three\n`;
		saveSource('deck-a', next, { fromShell: true });
		await deckVaultSettled();
		expect(saves).toEqual([next]);
		saveSource('deck-a', next, { fromShell: true });
		await deckVaultSettled();
		expect(saves).toEqual([next]);
		expect(await text(deckPath('deck-a'))).toBe(next);
	});

	it('a save from outside the editor is not folded into, so its edit is kept (checker, finding 2)', async () => {
		const { started, release } = await heldFirstSave();
		const s0 = `${deckA}- s0\n`;
		saveSource('deck-a', s0, { fromShell: true });
		await started;
		saveSource('deck-a', s0.replace('# Alpha', '# Alpha renamed')); // a rewrite from outside the editor (a backup's rename)
		saveSource('deck-a', `${s0}- typed\n`, { fromShell: true }); // the editor, which never took the rename
		release();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${s0.replace('# Alpha', '# Alpha renamed')}- typed\n`);
	});

	it('after a save fails with its edit in the doc, undoing that edit is still saved (checker, finding 1)', async () => {
		const { release } = await heldFirstSave();
		release();
		const realWrite = vault.write.bind(vault);
		let fail = true;
		vault.write = (async (p: string, d: never, m: never) => {
			if (fail && p === deckPath('deck-a')) {
				fail = false;
				throw new DOMException('the disk is full', 'QuotaExceededError');
			}
			return realWrite(p, d, m);
		}) as never;
		saveSource('deck-a', `${deckA}- B line\n`, { fromShell: true });
		await deckVaultSettled();
		expect(fail).toBe(false);
		vault.write = realWrite;
		saveSource('deck-a', deckA, { fromShell: true }); // the person undoes the line: the vault's own text again
		await deckVaultSettled();
		saveSource('deck-a', `${deckA}- C\n`, { fromShell: true });
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- C\n`);
	});

	it('a save the vault could not open for does not hold the next one (checker, finding 3)', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await decksReady();
		await deckVaultSettled();
		const io = await import('./deck-shelf-io');
		const errors: unknown[] = [];
		const stop = onSourceWriteError((e) => errors.push(e));
		io.reset(); // the engine opens again on the next save…
		pinStudioVault(null as never); // …and this time it cannot
		const first = io.queueSave('deck-a', deckA, `${deckA}- 1\n`);
		expect(await first).toBe(false);
		const second = io.queueSave('deck-a', `${deckA}- 1\n`, `${deckA}- 2\n`);
		expect(second).not.toBe(first);
		expect(await second).toBe(false);
		expect(errors.length).toBe(2); // each save tried, and each failure was told
		stop();
	});

	it('a merged save cut off by a reload is saved again from the boot cache', async () => {
		const { started, release } = await heldFirstSave();
		saveActiveDeck('deck-a', 0);
		const s0 = `${deckA}- landed\n`;
		const s2 = `${s0}- typed\n- flushed on pagehide\n`;
		saveSource('deck-a', s0, { fromShell: true });
		await started;
		saveSource('deck-a', `${s0}- typed\n`, { fromShell: true });
		saveSource('deck-a', s2, { fromShell: true }); // merged into the waiting save
		const hung = hangWrites((d) => (typeof d === 'string' ? d : d instanceof Uint8Array ? new TextDecoder().decode(d) : '').includes('flushed on pagehide'));
		release();
		await hung.reached; // s0 landed; the merged save is cut off by the reload
		const cached = mem.get(BOOT_SRC_LS) as string;
		hung.restore();
		expect(await text(deckPath('deck-a'))).toBe(s0);
		vi.restoreAllMocks();
		reload();
		mem.set(BOOT_SRC_LS, cached);
		await decksReady();
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(s2);
	});

	it('a save queued after a delete is not folded into a save queued before it', async () => {
		const { saves, started, release } = await heldFirstSave();
		saveSource('deck-a', `${deckA}- one more\n`, { fromShell: true });
		await started;
		saveSource('deck-a', `${deckA}- one more\n- two more\n`, { fromShell: true });
		await handOff();
		const io = await import('./deck-shelf-io');
		io.removeDeck('deck-a');
		io.queueSave('deck-a', '', '# Again\n');
		release();
		await deckVaultSettled();
		expect(saves).toEqual([`${deckA}- one more\n`, `${deckA}- one more\n- two more\n`, '# Again\n']);
	});
});

describe('the move-back (DECK_DIRECTION = local)', () => {
	it('puts every deck back in its key, read back, then removes its vault files', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		mem.set(DECK_DIRECTION_KEY, 'local');
		reload();
		const r = await moveDecksOutOfVault();
		expect(r).toEqual({ movedBack: 2, left: 0 });
		expect(JSON.parse(mem.get(SRC_PREFIX + 'deck-a') as string)).toBe(deckA);
		expect(await vault.list('Decks')).toEqual([]);
		expect(await vault.list('.feybon/decks', { recursive: true })).toEqual([]);
		expect(JSON.parse(mem.get(INDEX) as string).some((e: { vault?: true }) => e.vault)).toBe(false);
		reload();
		expect(loadSource('deck-b')).toBe(deckB);
	});
	it('moves back the doc\'s text, not a deck.md that trails it (the inversion review\'s finding 6)', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		// A save that wrote its pending file, then could not write deck.md.
		const realWrite = vault.write.bind(vault);
		vault.write = (async (p: string, d: never, m: never) => (p.endsWith('.md') ? Promise.reject(new DOMException('full', 'QuotaExceededError')) : realWrite(p, d, m))) as never;
		await new DeckVault({ vault, slot: 5 }).save('deck-a', deckA, `${deckA}- only in the doc\n`).catch(() => {});
		vault.write = realWrite;
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		mem.set(DECK_DIRECTION_KEY, 'local');
		reload();
		await moveDecksOutOfVault();
		expect(JSON.parse(mem.get(SRC_PREFIX + 'deck-a') as string)).toBe(`${deckA}- only in the doc\n`);
	});
	it('leaves a deck in the vault, still readable, when its key cannot be written', async () => {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		reload();
		const realSet = localStorage.setItem;
		localStorage.setItem = (k: string, v: string) => {
			if (k.startsWith(SRC_PREFIX)) throw new DOMException('full', 'QuotaExceededError');
			mem.set(k, v);
		};
		const r = await moveDecksOutOfVault();
		localStorage.setItem = realSet;
		expect(r).toEqual({ movedBack: 0, left: 2 });
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		expect(loadSource('deck-a')).toBe(deckA);
	});
});

describe('a deleted deck stays deleted when its files do not reach the Trash', () => {
	// The purge forgot the delete first and removed the files after: a vault that refused the remove (a full disk), or a
	// tab closed in between, left a file nobody had marked as deleted, and the next boot listed the deck again.
	const ids = () => loadDeckList().map((d) => d.id);
	const inTrash = async (id: string) => ((await shelfEngine()) as DeckVault).trashed(id);
	async function vaultDecks() {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('x') });
		await deckVaultSettled();
		await decksReady();
	}
	/** The vault refuses every remove until the returned function is called. */
	function refuseRemoves(): () => void {
		const remove = vault.remove.bind(vault);
		vault.remove = (async () => {
			throw new DOMException('full', 'QuotaExceededError');
		}) as never;
		const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
		return () => {
			vault.remove = remove;
			warned.mockRestore();
		};
	}

	it('refused by the vault: off the list after a reload, still in Deleted, and the next purge finishes it', async () => {
		await vaultDecks();
		const mend = refuseRemoves();
		stageDeckDelete('deck-a');
		let gone = 0;
		expect(purgeDeckDelete('deck-a', undefined, () => gone++)).toBe(true);
		await deckVaultSettled();
		expect(gone, 'its photos and undo history wait for its files').toBe(0);
		reload();
		await decksReady();
		expect(ids()).not.toContain('deck-a');
		expect(stagedDecks().map((s) => s.id)).toEqual(['deck-a']);
		mend();
		expect(purgeDeckDelete('deck-a', undefined, () => gone++)).toBe(true);
		await deckVaultSettled();
		expect(gone).toBe(1);
		expect(stagedDecks()).toEqual([]);
		expect(await inTrash('deck-a')).toContain(deckPath('deck-a'));
		reload();
		await decksReady();
		expect(ids()).not.toContain('deck-a');
	});

	it('the tab closes while the remove is under way: the next boot does not list it, and finishes the delete', async () => {
		const files = { blobs: memoryBlobs(), index: memoryIndex() };
		const openTab = async () => {
			vault = await openVault({ ...files, locks: memoryLocks(), channel: new BroadcastChannel(`deleted-${channels++}`) });
			pinStudioVault(vault as never);
			reload();
		};
		await openTab();
		await vaultDecks();
		let asked = false;
		vault.remove = (() => {
			asked = true;
			return new Promise(() => {}); // the tab is gone before the vault answers
		}) as never;
		stageDeckDelete('deck-a');
		purgeDeckDelete('deck-a');
		await expect.poll(() => asked).toBe(true);
		await openTab(); // the closed tab's locks went with it; the stored files did not
		await decksReady();
		expect(ids()).not.toContain('deck-a');
		expect(purgeDeckDelete('deck-a')).toBe(true);
		await deckVaultSettled();
		expect(stagedDecks()).toEqual([]);
		expect(await inTrash('deck-a')).toContain(deckPath('deck-a'));
	});

	it('restored from Deleted after a refused purge, it has lost its mark for good', async () => {
		await vaultDecks();
		const mend = refuseRemoves();
		stageDeckDelete('deck-a');
		const t = stagedAt('deck-a');
		purgeDeckDelete('deck-a');
		await deckVaultSettled();
		mend();
		expect(restoreDeckDelete('deck-a')).toBe(true);
		expect(loadSource('deck-a')).toBe(deckA);
		expect(purgeDeckDelete('deck-a', t), 'the old timer').toBe(false);
		expect(purgeDeckDelete('deck-a'), 'a boot').toBe(false);
		await deckVaultSettled();
		reload();
		await decksReady();
		expect(ids()).toContain('deck-a');
		expect(loadSource('deck-a')).toBe(deckA);
		expect(stagedDecks()).toEqual([]);
	});

	it('back on the list with its stage still stored (the write that ends one was refused): no purge deletes it', async () => {
		await vaultDecks();
		const index = mem.get(INDEX) as string;
		stageDeckDelete('deck-a');
		mem.set(INDEX, index);
		expect(purgeDeckDelete('deck-a')).toBe(false);
		await deckVaultSettled();
		expect(stagedDecks()).toEqual([]);
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		expect(ids()).toContain('deck-a');
	});

	/** This tab's purge of deck A claimed, its remove waiting for the deck's lock. Returns what lets it go. */
	async function purgeWaiting(): Promise<() => Promise<void>> {
		await vaultDecks();
		const dv = (await shelfEngine()) as DeckVault;
		let go!: () => void;
		const held = dv.withDeckLock('deck-a', () => new Promise<void>((r) => (go = r)));
		await expect.poll(() => go).toBeTruthy();
		stageDeckDelete('deck-a');
		purgeDeckDelete('deck-a');
		return async () => {
			go();
			await held;
			await deckVaultSettled();
		};
	}

	it('once a purge has claimed it, no tab puts it back from its stage: a Restore takes it from the Trash', async () => {
		const go = await purgeWaiting();
		await expect.poll(() => mem.get('feybon-studio-staged-deletes')).toContain('"moving":1'); // stored, for every tab
		expect(restoreDeckDelete('deck-a')).toBe(false);
		expect(ids()).not.toContain('deck-a');
		await go();
		expect(stagedDecks()).toEqual([]);
		expect(await inTrash('deck-a')).toContain(deckPath('deck-a'));
	});

	it('claimed by a tab that closed: a Restore waits for nobody, frees it and puts it back', async () => {
		await vaultDecks();
		stageDeckDelete('deck-a');
		mem.set('feybon-studio-staged-deletes', (mem.get('feybon-studio-staged-deletes') as string).replace('"moving":0', '"moving":1'));
		expect(restoreDeckDelete('deck-a')).toBe(false);
		await freeStagedDeck('deck-a');
		expect(restoreDeckDelete('deck-a')).toBe(true);
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		expect(ids()).toContain('deck-a');
	});

	it('a Restore waits for a purge that still has saves to land, and a stale read of the claim does not undo it', async () => {
		const go = await purgeWaiting();
		await expect.poll(() => mem.get('feybon-studio-staged-deletes')).toContain('"moving":1');
		const stale = mem.get('feybon-studio-staged-deletes') as string;
		let freed = false;
		const free = (async () => {
			const io = await import('./deck-shelf-io');
			expect(await io.movedToTrash('deck-a')).toBe(true);
			freed = true;
		})();
		await Promise.resolve();
		expect(freed).toBe(false);
		await go();
		await free;
		mem.set('feybon-studio-staged-deletes', stale); // what another tab may still read after the purge
		await freeStagedDeck('deck-a');
		expect(stagedDecks(), 'the vault decides: it is in the Trash, not free to restore from its stage').toEqual([]);
		expect(restoreDeckDelete('deck-a')).toBe(false);
	});

	it('freed and restored elsewhere before the remove got the deck\'s lock: its files stay', async () => {
		const index = mem.get(INDEX);
		const go = await purgeWaiting();
		const shelved = index ?? JSON.stringify([...loadDeckList().map((d) => ({ id: d.id, title: d.title, builtin: false, vault: true })), { id: 'deck-a', title: 'Alpha', builtin: false, vault: true }]);
		await expect.poll(() => mem.get('feybon-studio-staged-deletes')).toContain('"moving":1');
		mem.set(INDEX, shelved); // the other tab's Restore: on the list, no stage
		mem.delete('feybon-studio-staged-deletes');
		await go();
		expect(await text(deckPath('deck-a'))).toBe(deckA);
		expect(await inTrash('deck-a')).toEqual([]);
		expect(ids()).toContain('deck-a');
	});

	it('the claim needs no more room than the delete did', async () => {
		const go = await purgeWaiting();
		const size = mem.get('feybon-studio-staged-deletes')?.length; // the claim comes a moment later
		expect(mem.get('feybon-studio-staged-deletes')).toContain('"moving":0');
		await expect.poll(() => mem.get('feybon-studio-staged-deletes')).toContain('"moving":1');
		expect(mem.get('feybon-studio-staged-deletes')?.length).toBe(size);
		await go();
	});

	it('every deck deleted, then a new one made inside the Undo window: none of them comes back', async () => {
		await decksReady();
		saveSource('welcome', '# My words\n');
		await deckVaultSettled();
		for (const d of loadDeckList()) if (d.id !== 'welcome') stageDeckDelete(d.id);
		stageDeckDelete('welcome');
		expect(loadDeckList().length, 'there is always a deck to open').toBeGreaterThan(0);
		const made = createDeck('Fresh');
		expect(ids()).toEqual([made.id]);
		for (const d of stagedDecks()) purgeDeckDelete(d.id);
		await deckVaultSettled();
		reload();
		await decksReady();
		expect(ids()).toEqual([made.id]);
		expect(await inTrash('welcome')).toContain(deckPath('welcome'));
	});

	it('Delete everything while a purge is under way leaves no text behind', async () => {
		await decksReady();
		saveSource('welcome', '# Secret\n');
		await deckVaultSettled();
		stageDeckDelete('welcome');
		purgeDeckDelete('welcome');
		clearAllDecks();
		await deckVaultSettled();
		expect(await exists(deckPath('welcome'))).toBe(false);
		reload();
		await decksReady();
		expect(loadSource('welcome')).toBeNull();
	});

	it('Delete everything just after a purge of an unedited built-in puts nothing in the Trash', async () => {
		await decksReady();
		stageDeckDelete('welcome');
		purgeDeckDelete('welcome');
		clearAllDecks();
		await deckVaultSettled();
		expect(await inTrash('welcome')).toEqual([]);
	});

	it('a built-in that was the last deck listed goes to the Trash, refused once or not', async () => {
		await decksReady();
		saveSource('welcome', '# My words\n');
		await deckVaultSettled();
		for (const d of loadDeckList()) if (d.id !== 'welcome') stageDeckDelete(d.id);
		stageDeckDelete('welcome');
		const mend = refuseRemoves();
		purgeDeckDelete('welcome');
		await deckVaultSettled();
		mend();
		reload();
		await decksReady();
		expect(loadSource('welcome'), 'the edit is not back').toBeNull();
		expect(purgeDeckDelete('welcome')).toBe(true);
		await deckVaultSettled();
		expect(await (await vault.readDeleted(deckPath('welcome'))).text()).toBe('# My words\n');
		expect(await exists(deckPath('welcome'))).toBe(false);
	});

	it('a built-in restored after its text landed and its remove was refused: the next edit does not double the text', async () => {
		await decksReady();
		const shipped = deckSource(DECKS.find((d) => d.id === 'welcome') as (typeof DECKS)[number]);
		stageDeckDelete('welcome');
		const mend = refuseRemoves();
		purgeDeckDelete('welcome');
		await deckVaultSettled();
		mend();
		expect(restoreDeckDelete('welcome')).toBe(true);
		expect(loadSource('welcome')).toBe(shipped);
		expect(saveSource('welcome', `${shipped}\n- mine\n`, { fromShell: true })).toBe(true);
		await deckVaultSettled();
		expect(await text(deckPath('welcome'))).toBe(`${shipped}\n- mine\n`);
	});
});

describe('a built-in deck reaches Deleted (Pentimento §5, the owner\'s pick "2A")', () => {
	// An unedited built-in has no file in the vault, so its delete used to leave nothing in the Trash, and Deleted could
	// never bring it back. Its purge now writes its text first, and the remove sends it to the Trash like any deck.
	const welcome = () => DECKS.find((d) => d.id === 'welcome') as (typeof DECKS)[number];
	const entryOf = (id: string) => (JSON.parse(mem.get(INDEX) as string) as { id: string; builtin: boolean; vault?: true }[]).find((e) => e.id === id);

	it('is listed while staged, lands in the Trash with its text, and Restore lists it again as the same built-in', async () => {
		await decksReady();
		expect(await vault.list('Decks')).toEqual([]); // no built-in has a file yet
		const before = deckSource(welcome());
		expect(stageDeckDelete('welcome')).toBe(true);
		expect(stagedDecks().map((s) => [s.id, s.name])).toEqual([['welcome', welcome().title]]);
		expect(purgeDeckDelete('welcome')).toBe(true);
		await deckVaultSettled();
		const dv = (await shelfEngine()) as DeckVault;
		expect(await dv.trashed('welcome')).toContain(deckPath('welcome'));
		expect(await (await vault.readDeleted(deckPath('welcome'))).text()).toBe(before);
		expect(entryOf('welcome')).toBeUndefined();

		await dv.restore('welcome');
		await hydrate();
		expect(entryOf('welcome')).toMatchObject({ builtin: true, vault: true });
		expect(loadSource('welcome')).toBe(before);
		expect(await dv.trashed('welcome')).toEqual([]);
	});

	it('deleted before the vault\'s first read ends, it is listed at once, and its purge after that read keeps its text', async () => {
		// An iPhone's first visit read the vault for over 35 s in the iOS Simulator; a delete in that time showed "Nothing
		// deleted" and its purge left no text in the Trash (#4457). The shell's timer waits for the read (`decksReady`).
		const before = deckSource(welcome());
		expect(stageDeckDelete('welcome')).toBe(true);
		expect(stagedDecks().map((s) => s.id)).toEqual(['welcome']);
		await decksReady();
		expect(purgeDeckDelete('welcome')).toBe(true);
		await deckVaultSettled();
		expect(await (await vault.readDeleted(deckPath('welcome'))).text()).toBe(before);
	});

	it('while its text is on its way to the Trash, no tab lists it again from the file that lives a moment', async () => {
		await decksReady();
		stageDeckDelete('welcome');
		purgeDeckDelete('welcome');
		expect(mem.has('feybon-studio-keeping')).toBe(true);
		await deckVaultSettled();
		expect(mem.has('feybon-studio-keeping'), 'cleared once the remove landed').toBe(false);
		// Another tab reads the vault in that moment: the file is live and the mark is set. It lists nothing.
		await vault.write(deckPath('getting-started'), deckSource(DECKS.find((d) => d.id === 'getting-started') as (typeof DECKS)[number]));
		stageDeckDelete('getting-started');
		mem.set('feybon-studio-keeping', JSON.stringify({ 'getting-started': Date.now() }));
		reload();
		await decksReady();
		expect(entryOf('getting-started')).toBeUndefined();
	});

	it('an edited built-in keeps its edit: the purge writes nothing over the file it has', async () => {
		await decksReady();
		const edited = `${deckSource(welcome())}\n- my edit\n`;
		expect(saveSource('welcome', edited)).toBe(true);
		await deckVaultSettled();
		stageDeckDelete('welcome');
		purgeDeckDelete('welcome');
		await deckVaultSettled();
		expect(await (await vault.readDeleted(deckPath('welcome'))).text()).toBe(edited);
	});

	it('a text write that fails keeps it in Deleted, off the list, and the next purge sends it to the Trash', async () => {
		await decksReady();
		const write = vault.write.bind(vault);
		vault.write = (async () => {
			throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
		}) as never;
		const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
		stageDeckDelete('welcome');
		expect(purgeDeckDelete('welcome')).toBe(true);
		await deckVaultSettled();
		vault.write = write;
		expect(entryOf('welcome')).toBeUndefined();
		expect(stagedDecks().map((s) => s.id)).toEqual(['welcome']);
		expect(warned).toHaveBeenCalledWith(expect.stringContaining('stays in Deleted'), expect.anything());
		warned.mockRestore();
		expect(purgeDeckDelete('welcome')).toBe(true);
		await deckVaultSettled();
		expect(stagedDecks()).toEqual([]);
		expect(await (await vault.readDeleted(deckPath('welcome'))).text()).toBe(deckSource(welcome()));
	});

	it('Delete everything drops a staged built-in: its late purge writes nothing to the Trash', async () => {
		await decksReady();
		stageDeckDelete('welcome');
		clearAllDecks();
		expect(stagedDecks()).toEqual([]);
		expect(purgeDeckDelete('welcome')).toBe(false); // the Undo window's timer, firing late
		await deckVaultSettled();
		expect(await ((await shelfEngine()) as DeckVault).trashed('welcome')).toEqual([]);
	});

	it('with decks kept in localStorage, a staged built-in is not listed: it would not reach the Trash', async () => {
		mem.set(DECK_DIRECTION_KEY, 'local');
		await decksReady();
		stageDeckDelete('welcome');
		expect(stagedDecks()).toEqual([]);
	});
});

// A deck opened before its text is here (#4725): on main a starter stood in for it, and the starter was saved over it.
describe('a deck that opens before its text', () => {
	const entry = () => loadDeckList().find((d) => d.id === 'deck-a') as Parameters<typeof sourceToOpen>[0];
	/** Deck A in the vault, then a page with no start copy of it, its vault not read yet. */
	async function bootWithoutCopy() {
		seedLegacy();
		await moveDecksIntoVault({ pack: pack('today') });
		await deckVaultSettled();
		reload();
		mem.delete(BOOT_SRC_LS);
		vi.spyOn(console, 'warn').mockImplementation(() => {});
	}
	/** The open deck's own save, as use-local-save.ts makes it. */
	const fromShell = (source: string) => saveSource('deck-a', source, { fromShell: true });
	afterEach(() => vi.restoreAllMocks());

	it('opens as waiting, and its saves are refused until the editor has taken the text', async () => {
		await bootWithoutCopy();
		expect(sourceToOpen(entry())).toBe('');
		expect(textAwaited('deck-a')).toBe(true);
		await decksReady();
		// The text is on the shelf now, and the editor still shows none of it: the save that lost the deck.
		expect(deckLoaded('deck-a')).toBe(true);
		expect(fromShell('x')).toBe(false);
		expect(deckSourceFor(entry())).toBe(deckA);
		expect(textAwaited('deck-a')).toBe(false);
		expect(fromShell(`${deckA}- three\n`)).toBe(true);
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(`${deckA}- three\n`);
	});

	it('a vault that cannot be read leaves it waiting, and nothing is saved', async () => {
		await bootWithoutCopy();
		sourceToOpen(entry());
		const list = vi.spyOn(DeckVault.prototype, 'readAll').mockRejectedValue(new Error('unreadable'));
		await expect(decksReady()).rejects.toThrow('unreadable');
		list.mockRestore();
		expect(textAwaited('deck-a')).toBe(true);
		expect(fromShell('x')).toBe(false);
		await deckVaultSettled();
		expect(await text(deckPath('deck-a'))).toBe(deckA);
	});

	it('a deck the vault has no file for opens on its starter, ready to edit', async () => {
		await bootWithoutCopy();
		const deck = entry();
		sourceToOpen(deck);
		await vault.remove(deckPath('deck-a'));
		await vault.list('.feybon/decks/deck-a', { recursive: true }).then((all) => Promise.all(all.map((e) => vault.remove(e.path))));
		await decksReady();
		const opened = deckSourceFor(deck);
		expect(textAwaited('deck-a')).toBe(false);
		expect(fromShell(`${opened}\nmore\n`)).toBe(true);
	});

	it('a deck already in this browser never waits', () => {
		seedLegacy();
		expect(sourceToOpen(entry())).toBe(deckA);
		expect(textAwaited('deck-a')).toBe(false);
	});
});

// What a live session could not take goes into a deck of its own, which is not on screen: no startup copy holds it, so a reload
// before its save landed lost the last letters (StudioShell `keepCopy`).
describe('a copy saved beside the open deck, when a reload cuts its save off', () => {
	/** As `keepCopy` does: a deck is made at the first letter, and its text saved at each one. */
	const copy = (title: string, body: string, id?: string) => {
		const to = id ?? createDeck(title, body).id;
		expect(saveSource(to, body)).toBe(true);
		return to;
	};
	const Q = '# Talk (my copy)\n\nBody.Q\n';
	const QRS = '# Talk (my copy)\n\nBody.QRS\n';
	const next = async () => {
		reload();
		await decksReady();
		await deckVaultSettled();
	};
	const cutOff = async (when?: (data: unknown) => boolean) => {
		const hung = hangWrites(when);
		return { ...hung, cut: async () => { await hung.reached; await handOff(); hung.restore(); await next(); } };
	};

	it('has every letter when the first save landed and the next did not', async () => {
		await vaultOnDeckA();
		const id = copy('Talk', Q);
		await deckVaultSettled();
		expect(recorded(id), 'a save that landed leaves nothing kept').toEqual([]);
		const hung = await cutOff();
		copy('Talk', QRS, id);
		await hung.cut();
		expect(await text(deckPath(id))).toBe(QRS);
		expect(loadSource(id)).toBe(QRS);
	});
	it('is there, and on the list, when not even its first save landed; so are two at once', async () => {
		await vaultOnDeckA();
		const hung = await cutOff();
		const one = copy('Talk', Q);
		const two = copy('Other', '# Other (my copy)\n\nX\n');
		copy('Talk', QRS, one);
		await hung.cut();
		expect(await text(deckPath(one))).toBe(QRS);
		expect(await text(deckPath(two))).toBe('# Other (my copy)\n\nX\n');
		expect(loadDeckList().map((d) => d.id)).toEqual(expect.arrayContaining([one, two]));
	});
	it('stays gone when it was deleted before the next start', async () => {
		await vaultOnDeckA();
		const hung = hangWrites();
		const id = copy('Talk', Q);
		await hung.reached;
		await handOff();
		expect(recorded(id)).toHaveLength(1);
		hung.restore();
		mem.set(INDEX, JSON.stringify(JSON.parse(mem.get(INDEX) as string).filter((e: { id: string }) => e.id !== id)));
		await next();
		expect(await exists(deckPath(id))).toBe(false);
	});
	it('says the storage is full when its text cannot be kept, and still saves it', async () => {
		await vaultOnDeckA();
		const heard: string[] = [];
		const stop = onSourceWriteError(({ deckId, error }) => heard.push(`${deckId} ${(error as Error).name}`));
		const set = localStorage.setItem;
		localStorage.setItem = (k: string, v: string) => {
			if (/-(typed|early)-/.test(k)) throw new DOMException('full', 'QuotaExceededError');
			set.call(localStorage, k, v);
		};
		try {
			const id = copy('Talk', Q);
			await deckVaultSettled();
			expect(new Set(heard)).toEqual(new Set([`${id} QuotaExceededError`]));
			expect(await text(deckPath(id))).toBe(Q);
		} finally {
			localStorage.setItem = set;
			stop();
		}
	});
	it('says so when the vault refuses it, and the next start saves it', async () => {
		const realWrite = await vaultOnDeckA();
		const heard: string[] = [];
		const stop = onSourceWriteError(({ deckId }) => heard.push(deckId));
		vault.write = (() => Promise.reject(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }))) as never;
		const id = copy('Talk', Q);
		await deckVaultSettled();
		stop();
		expect(heard).toContain(id);
		vault.write = realWrite;
		await next();
		expect(await text(deckPath(id))).toBe(Q);
	});
});
