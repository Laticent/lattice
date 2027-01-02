// @vitest-environment node
// A page beside others on the real deck store: a deck deleted, made again or given a new history while text typed here or in a
// closed page still waits (#4617). Each order lost, doubled or brought back text, or hung a new tab, in an earlier build of #4693.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { openMemoryVault, type VaultHandle } from '@/lib/vault';
import { newPageId, type Step, stepsOf } from '@/lib/vault/text-steps';
import { installMemoryStorage } from '@/test/memory-storage';
import { endPageTimers } from '@/test/page-timers';
import { random } from '@/test/seeded';
import { shelfEngine, UNSAVED_LS } from './deck-shelf-io';
import { DeckVault, deckMetaDir, deckPath } from './deck-vault';
import { moveDecksIntoVault } from './deck-vault-move';
import { pinStudioVault } from './media-vault';
import { acceptDeckText, createDeck, deckSourceFor, decksReady, deckVaultSettled, loadSource, onDeckMerged, resetShelfForTests, restoreDeckDelete, SRC_PREFIX, saveActiveDeck, saveSource, shelfInternals, stageDeckDelete, stagedDecks } from './studio-store';
import { EARLY_PREFIX, earlyTyped, sumOf } from './typed-early';
import { typedRecords } from './typed-records';
import { saveSharedCopy } from './use-deck-wait';

// Hashed in the same turn: the thread pool's answer comes at no fixed turn, and `turns` below counts turns.
vi.mock('@/lib/vault/path', async (real) => (await import('@/test/hash-now')).hashNow(real));

const mem = installMemoryStorage();
const stopTimers = endPageTimers();
const T = '# Alpha\n\n- one\n- two\n';
const T2 = '# Beta\n\n- three\n';
let vault: VaultHandle;
/** The page's document, one for the whole file: the store listens to it once. */
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
// Web Locks shared by "tabs"; a closed tab's locks go.
type W = { tab: object; go: () => void };
type Hold = (lock: object | null) => unknown;
type Tab = Awaited<ReturnType<typeof other>>;
let held: Map<string, W[]>;
/** A tab keeps the locks and the vault it opened with: its timers can outlast its test, and must not reach the next one's. */
const forTab = (tab: object, table = held) => ({
	request: async (name: string, o: { ifAvailable?: boolean } | Hold, f?: Hold) => {
		const fn = f ?? (o as Hold);
		const opt = f ? (o as { ifAvailable?: boolean }) : {};
		const line = table.get(name) ?? [];
		table.set(name, line);
		if (opt?.ifAvailable && line.length) return fn(null);
		const w: W = { tab, go: () => {} };
		const ready = new Promise<void>((r) => (w.go = r));
		line.push(w);
		if (line[0] === w) w.go();
		await ready;
		try {
			return await fn({});
		} finally {
			const was = line[0] === w;
			const i = line.indexOf(w);
			if (i >= 0) line.splice(i, 1);
			if (was) line[0]?.go();
		}
	},
	query: async () => ({ held: [...table].filter(([, l]) => l.length).map(([name]) => ({ name })) }),
});
const closeTab = (tab: object) => {
	for (const l of held.values()) {
		const was = l[0];
		l.splice(0, l.length, ...l.filter((w) => w.tab !== tab));
		if (l[0] !== was) l[0]?.go();
	}
};
let me = {};
const load = () => {
	closeTab(me);
	me = {};
	vi.stubGlobal('navigator', { locks: forTab(me) });
	resetShelfForTests();
};
const text = async (id = 'deck-a') => (await vault.read(deckPath(id))).text();
/** Let the store work for `n` turns of the event loop. No step of it waits on a clock or the disk, so a count is enough. */
const turns = async (n = 200) => {
	for (let i = 0; i < n; i++) await new Promise<void>((r) => setImmediate(r));
};
/** Another page: its own engine on the shared vault, locks and localStorage; `stop(path)` hangs a write. */
async function other(name: string, slot: number, stop: (p: string) => boolean) {
	const tab = {};
	const [locks, own] = [held, vault];
	const lk = forTab(tab);
	const mine = globalThis.navigator;
	vi.stubGlobal('navigator', { locks: lk });
	void lk.request(`feybon-tab-${name}`, () => new Promise(() => {}));
	void lk.request(`feybon-deck-slot-${slot}`, () => new Promise(() => {}));
	const v = Object.create(own, { write: { value: (...a: Parameters<VaultHandle['write']>) => (stop(a[0]) ? new Promise(() => {}) : own.write(...a)) } });
	const records = typedRecords({
		early: earlyTyped(name, { local: localStorage }),
		pages: async () =>
			new Set(
				[...locks]
					.filter(([, l]) => l.length)
					.map(([n]) => n)
					.filter((n) => n.startsWith('feybon-tab-'))
					.map((n) => n.slice(11)),
			),
	});
	const dv = new DeckVault({ vault: v, slot, records } as never);
	vi.stubGlobal('navigator', mine);
	return { dv, close: () => closeTab(tab), stop: (f: typeof stop) => (stop = f) };
}
beforeEach(async () => {
	vi.stubGlobal('document', doc);
	vi.stubGlobal('addEventListener', globalThis.addEventListener ?? (() => {}));
	mem.clear();
	held = new Map();
	vault = await openMemoryVault();
	await twoDecks();
});
/** Decks a and b in the vault, read by this page, with a open. */
async function twoDecks() {
	pinStudioVault(vault as never);
	load();
	mem.set(
		'feybon-studio-deck-index',
		JSON.stringify([
			{ id: 'deck-a', title: 'A', builtin: false },
			{ id: 'deck-b', title: 'B', builtin: false },
		]),
	);
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(T));
	mem.set(SRC_PREFIX + 'deck-b', JSON.stringify(T2));
	await moveDecksIntoVault({ pack: async () => new Blob(['z']) });
	await deckVaultSettled();
	load();
	await decksReady();
	await deckVaultSettled();
	saveActiveDeck('deck-a', 0);
}
afterEach(() => {
	pinStudioVault(undefined);
	vi.unstubAllGlobals();
});

it('a deck deleted on another device keeps the text typed here while the delete waited', async () => {
	saveSource('deck-a', `${T}- l1\n`, { fromShell: true });
	await deckVaultSettled();
	const shown: string[] = [];
	const off = onDeckMerged((e: { text: string }) => shown.push(e.text));
	const dv = (await shelfEngine()) as DeckVault;
	let go!: () => void;
	void dv.withDeckLock('deck-a', () => new Promise<void>((r) => (go = r)));
	await turns();
	const rm = dv.syncRemove('deck-a');
	saveSource('deck-a', `${T}- l1\n- l2\n`, { fromShell: true });
	await turns();
	go();
	await rm;
	await deckVaultSettled();
	off();
	expect(await text().catch(() => 'NO FILE')).toBe(`${T}- l1\n- l2\n`);
});

it('a new tab loads beside a tab paused in a save', async () => {
	const b = await other('bbb', 9, () => false);
	await b.dv.save('deck-a', T, `${T}- b0\n`);
	b.stop((p) => p.endsWith('.md'));
	void b.dv.save('deck-a', `${T}- b0\n`, `${T}- b0\n- b1\n`);
	await turns();
	load();
	const r = await Promise.race([decksReady().then(() => 'ready'), turns(5000).then(() => 'HUNG')]);
	saveSource('deck-b', `${T2}- typed in b\n`);
	await turns();
	b.close();
	await turns();
	expect(r).toBe('ready');
});

it('another tab turns its pending file into an update file while this one reads it', async () => {
	const b = await other('bbb', 9, () => false);
	saveSource('deck-a', `${T}- a1\n`, { fromShell: true });
	await deckVaultSettled(); // this tab has the doc open
	await b.dv.save('deck-a', `${T}- a1\n`, `# B\n${T}- a1\n`);
	const dv = (await shelfEngine()) as DeckVault;
	const real = vault.read.bind(vault);
	let once = true;
	vault.read = (async (p: string) => {
		if (once && p.includes('/pending/')) {
			once = false;
			await b.dv.promoteAll();
		}
		return real(p);
	}) as never;
	const got = await dv.hear('deck-a').catch((e: Error) => `REJECTED ${e.message}`);
	vault.read = real;
	expect(got).toBe(`# B\n${T}- a1\n`);
});

it('sync opens a deck that has edits waiting here', async () => {
	let bad = false;
	const c = await other('ccc', 12, () => false);
	await c.dv.save('deck-a', T, `${T}- c1\n`);
	const rw = vault.write.bind(vault);
	vault.write = (async (p: string, d: never, m: never) => {
		if (bad) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
		return rw(p, d, m);
	}) as never;
	bad = true;
	await c.dv.save('deck-a', `${T}- c1\n`, `${T}- c1\n- c2\n`).catch(() => {});
	bad = false;
	const o = await other('ooo', 13, () => false);
	await o.dv.remove('deck-a'); // deleted in another tab, restored in this one
	await c.dv.restore('deck-a');
	await c.dv.syncRefresh('deck-a');
	const { merged } = await c.dv.save('deck-a', `${T}- c1\n- c2\n`, `${T}- c1\n- c2\n- c3\n`);
	expect(merged).toBe(`${T}- c1\n- c2\n- c3\n`);
});

it('the vault opens late: a line typed, then deleted', async () => {
	load();
	await decksReady();
	await deckVaultSettled();
	const io = await import('./deck-shelf-io');
	io.reset();
	pinStudioVault({
		get deviceId() {
			return undefined;
		},
	} as never);
	const mv = await import('./media-vault');
	const spy = vi.spyOn(mv, 'studioVault').mockRejectedValueOnce(new Error('no chunk'));
	pinStudioVault(vault as never);
	const ok1 = await io.queueSave('deck-a', T, `${T}- gone\n`);
	await shelfEngine(); // another deck's work opens the vault
	await io.queueSave('deck-a', `${T}- gone\n`, T);
	spy.mockRestore();
	expect(ok1).toBe(false);
	expect(await text()).toBe(T);
});

it("a closed page's text taken in, then the deck deleted and restored", async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	try {
		const b = await other('bbb', 9, () => false);
		await b.dv.save('deck-a', T, `${T}- b0\n`);
		b.stop((p) => p.includes('/pending/'));
		void b.dv.save('deck-a', `${T}- b0\n`, `${T}- b0\n- b1\n`);
		await turns();
		b.close();
		const d = await other('ddd', 10, () => false);
		await d.dv.fullText('deck-a'); // takes the record in (the move back, or any catch-up)
		await d.dv.remove('deck-a');
		await d.dv.restore('deck-a');
		for (let i = 0; i < 3; i++) {
			await d.dv.save('deck-a', `${T}- b0\n`, `${T}- b0\n`);
			vi.setSystemTime(Date.now() + 11_000);
		}
		expect(await text()).toContain('- b1');
	} finally {
		vi.useRealTimers();
	}
});

it('a deck deleted and made again from the same first text', async () => {
	const S0 = '# Welcome\n\n- x\n';
	const a = await other('aaa', 8, () => false);
	await a.dv.save('w', S0, S0);
	a.close();
	const b = await other('bbb', 9, (p) => p.includes('/pending/'));
	void b.dv.save('w', S0, `${S0}- old\n`);
	await turns();
	b.close();
	const d = await other('ddd', 10, () => false);
	await d.dv.remove('w');
	d.close();
	const e = await other('eee', 11, () => false);
	const { merged } = await e.dv.save('w', S0, `${S0}- new\n`);
	expect(merged).toBe(`${S0}- new\n`);
});

it('the history replaced while a page has the deck open', async () => {
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, `${T}- a1\n`);
	const b = await other('bbb', 9, () => false);
	const cur = await text();
	await b.dv.dropHistory('deck-a');
	await b.dv.save('deck-a', cur, `${cur}- b1\n`);
	const { merged } = await a.dv.save('deck-a', `${T}- a1\n`, `${T}- a1\n- a2\n`);
	expect(merged.split('# Alpha').length).toBe(2);
});

const lines = (t: string, line: string) => t.split('\n').filter((l) => l === line).length;
const never = () => new Promise(() => {});

it('a deck switch and a reload before the save lands, beside a closed page: the line stays once', async () => {
	saveSource('deck-a', `${T}- a0\n`, { fromShell: true });
	await deckVaultSettled();
	const q = await other('qqq', 9, (p) => p.includes('/pending/'));
	void q.dv.save('deck-a', `${T}- a0\n`, `# Q\n${T}- a0\n`);
	await turns();
	q.close();
	const real = vault.write.bind(vault);
	vault.write = never as never;
	saveSource('deck-a', `${T}- a0\n- a1\n`, { fromShell: true });
	await turns();
	saveActiveDeck('deck-b', 0);
	saveSource('deck-b', `${T2}- b1\n`, { fromShell: true });
	await turns();
	closeTab(me);
	vault.write = real;
	load();
	await decksReady();
	await deckVaultSettled();
	await turns();
	expect(lines(await text(), '- a1')).toBe(1);
});

it("a page's first save cut off before its deck was open, beside a closed page's record: both lines stay once", async () => {
	const q = await other('qqq', 9, (p) => p.includes('/pending/'));
	void q.dv.save('deck-a', T, `# Q\n${T}`);
	await turns();
	q.close();
	load(); // the page opens and its first line is typed while the vault does not answer yet
	const { list } = vault;
	vault.list = never as never;
	saveSource('deck-a', `${T}- a1\n`, { fromShell: true });
	await turns();
	closeTab(me);
	vault.list = list;
	load();
	await decksReady();
	await deckVaultSettled();
	await turns();
	const now = await text();
	expect([lines(now, '# Q'), lines(now, '- a1')]).toEqual([1, 1]);
});

it('a record seen late, after a reload showed the startup copy: the line stays once', async () => {
	saveSource('deck-a', `${T}- a0\n`, { fromShell: true });
	await deckVaultSettled();
	const real = vault.write.bind(vault);
	vault.write = never as never;
	saveSource('deck-a', `${T}- a0\n- a1\n`, { fromShell: true });
	await turns();
	const late = [...mem.entries()].filter(([k]) => k.includes('typed'));
	for (const [k] of late) mem.delete(k);
	closeTab(me);
	vault.write = real;
	load();
	await decksReady();
	await deckVaultSettled();
	for (const [k, v] of late) mem.set(k, v);
	saveSource('deck-a', `${T}- a0\n- a1\n- a2\n`, { fromShell: true });
	await deckVaultSettled();
	await turns();
	expect(lines(await text(), '- a1')).toBe(1);
});

it('two pages save the same new line at once (one live session in two tabs): it stays once', async () => {
	const a = await other('aaa', 8, () => false);
	const b = await other('bbb', 9, () => false);
	const both = `${T}- a0\n- b0\n`;
	await a.dv.save('deck-a', T, `${T}- a0\n`);
	await b.dv.save('deck-a', `${T}- a0\n`, both);
	await a.dv.hear('deck-a');
	await a.dv.save('deck-a', both, `${both}- same\n`);
	const { merged } = await b.dv.save('deck-a', both, `${both}- same\n`);
	expect(lines(merged, '- same')).toBe(1);
});

it('typing goes on while a delete arrives and a promotion waits, then the page closes: nothing typed is lost', async () => {
	const a = await other('aaa', 8, () => false);
	const t0 = `${T}- a0\n`;
	await a.dv.save('deck-a', T, t0);
	let go!: () => void;
	void a.dv.withDeckLock('deck-a', () => new Promise<void>((r) => (go = r)));
	await turns();
	const removed = a.dv.syncRemove('deck-a');
	await turns();
	const first = a.dv.save('deck-a', t0, `${t0}- a1\n`);
	await turns();
	void a.dv.promoteAll().catch(() => {});
	await turns();
	const real = vault.remove.bind(vault);
	let _typed: Promise<unknown> | null = null;
	let pending = 0;
	let stopped!: () => void;
	const stop = new Promise<void>((r) => (stopped = r));
	vault.remove = (async (...args: Parameters<VaultHandle['remove']>) => {
		_typed ??= a.dv.save('deck-a', `${t0}- a1\n`, `${t0}- a1\n- a2\n`);
		const out = await real(...args);
		if (!args[0].includes('/pending/') || ++pending < 2) return out;
		stopped();
		return never();
	}) as never;
	go();
	await removed;
	await first;
	await Promise.race([stop, turns(2000)]);
	a.close();
	vault.remove = real;
	const b = await other('bbb', 9, () => false);
	const t = await text();
	expect((await b.dv.save('deck-a', t, `# B\n${t}`)).merged).toBe(`# B\n${t0}- a1\n- a2\n`);
});

it('a save that failed, the deck deleted, made again and restored, then sync (main loses it too): the text is kept', async () => {
	const c = await other('ccc', 12, () => false);
	await c.dv.save('deck-a', T, `${T}- c1\n`);
	const real = vault.write.bind(vault);
	vault.write = (async (...args: Parameters<VaultHandle['write']>) => {
		if (args[0].includes('/pending/')) throw new Error('full');
		return real(...args);
	}) as never;
	await c.dv.save('deck-a', `${T}- c1\n`, `${T}- c1\n- c2\n`).catch(() => {});
	vault.write = real;
	const o = await other('ooo', 13, () => false);
	await o.dv.remove('deck-a');
	await o.dv.save('deck-a', `${T}- c1\n`, `${T}- c1\n- o1\n`);
	await o.dv.remove('deck-a');
	await c.dv.restore('deck-a');
	await c.dv.syncRefresh('deck-a');
	c.close();
	const e = await other('eee', 14, () => false);
	expect((await e.dv.land('deck-a')) ?? (await text())).toContain('- c2');
});

it.each<[string, (x: Tab, y: Tab) => Tab]>([['this page', (x) => x], ['a page that closed', (_, y) => y]])('the vault refuses a delete, and %s has a line it could not save: the line is there when the deck is restored from Deleted', async (_, who) => {
	const [x, y] = [await other('xxx', 12, () => false), await other('yyy', 13, () => false)];
	await x.dv.save('deck-a', T, `${T}- a1\n`);
	await y.dv.land('deck-a');
	const works = failing((p) => p.includes('/.feybon/') || p.startsWith('.feybon/') || p.endsWith('.md'));
	who(x, y).dv.edit('deck-a', { base: `${T}- a1\n`, next: `${T}- a1\n- not saved\n` });
	y.close();
	const remove = vault.remove.bind(vault);
	vault.remove = (() => Promise.reject(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))) as never;
	await expect(x.dv.remove('deck-a')).rejects.toThrow('full');
	vault.remove = remove;
	works();
	x.close();
	const later = await other('zzz', 14, () => false);
	await later.dv.land('deck-a');
	expect(await text()).toBe(`${T}- a1\n- not saved\n`);
});

it('another program changes deck.md while the deck is open, then a save (main overwrites it too): the change is kept', async () => {
	saveSource('deck-a', `${T}- a0\n`, { fromShell: true });
	await deckVaultSettled();
	await vault.write(deckPath('deck-a'), `${T}- a0\n- outside\n`);
	saveSource('deck-a', `${T}- a0\n- a1\n`, { fromShell: true });
	await deckVaultSettled();
	expect(await text()).toContain('- outside');
});

/** Two pages that both show "a0", with the same line typed in the second and not saved. */
async function sameLine() {
	const [a, b] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false)];
	const t = `${T}- a0\n`;
	await a.dv.save('deck-a', T, t);
	await b.dv.land('deck-a');
	b.dv.edit('deck-a', { base: t, next: `${t}- same\n` });
	return { a, b, t };
}
const failing = (when: (p: string) => boolean) => {
	const real = vault.write.bind(vault);
	vault.write = (async (...args: Parameters<VaultHandle['write']>) => {
		if (when(args[0])) throw new Error('full');
		return real(...args);
	}) as never;
	return () => void (vault.write = real as never);
};
/** A landing that cannot write deck.md. */
const refused = async ({ dv }: { dv: DeckVault }) => {
	const works = failing((p) => p.endsWith('.md'));
	await dv.land('deck-a').catch(() => {});
	works();
};

it('the same line from two tabs, and the vault has moved on when the second one saves: it stays once', async () => {
	const { a, b, t } = await sameLine();
	await a.dv.save('deck-a', t, `${t}- same\n`);
	await a.dv.save('deck-a', `${t}- same\n`, `${t}- same\n- more\n`);
	await b.dv.land('deck-a');
	expect(await text()).toBe(`${t}- same\n- more\n`);
});

it('the same line from two tabs, and the second one closes before it saves: it stays once', async () => {
	const { a, b, t } = await sameLine();
	await a.dv.save('deck-a', t, `${t}- same\n`);
	await a.dv.save('deck-a', `${t}- same\n`, `${t}- same\n- more\n`);
	b.close();
	const c = await other('ccc', 10, () => false);
	await c.dv.land('deck-a');
	expect(await text()).toBe(`${t}- same\n- more\n`);
});

it("a tab that saved before deletes the other tab's newest line, so its text is one the vault had a moment ago: the line stays gone", async () => {
	const a = await other('aaa', 8, () => false);
	const b = await other('bbb', 9, () => false);
	const [one, two, three] = [`${T}- a1\n`, `${T}- a1\n- b1\n`, `${T}- a1\n- b1\n- b2\n`];
	await a.dv.save('deck-a', T, one);
	await b.dv.save('deck-a', one, two);
	await b.dv.save('deck-a', two, three);
	expect(await a.dv.hear('deck-a')).toBe(three);
	await a.dv.save('deck-a', three, two);
	expect(await text()).toBe(two);
});

it('the other tab typed the same line and took it out again: this one is kept', async () => {
	const { a, b, t } = await sameLine();
	await a.dv.save('deck-a', t, `${t}- same\n`);
	await a.dv.save('deck-a', `${t}- same\n`, t);
	await b.dv.land('deck-a');
	expect(await text()).toBe(`${t}- same\n`);
});

it('deck.md could not be written, another page wrote it, then the first saves again: the line stays', async () => {
	const { a, b, t } = await sameLine();
	await refused(b);
	await a.dv.land('deck-a');
	expect(await text()).toBe(`${t}- same\n`);
	await b.dv.land('deck-a');
	expect(await text()).toBe(`${t}- same\n`);
});

it('a page closes with its line saved and its record still there: the line stays', async () => {
	const { b, t } = await sameLine();
	const left = [...mem.entries()].filter(([k]) => k.includes('typed'));
	expect(left).toHaveLength(1);
	await b.dv.land('deck-a');
	for (const [k, v] of left) mem.set(k, v);
	b.close();
	const c = await other('ccc', 10, () => false);
	await c.dv.land('deck-a');
	expect(await text()).toBe(`${t}- same\n`);
});

it('two pages end on the same text by taking out different ones of two equal lines: one is left', async () => {
	const [a, b] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false)];
	const two = '# A\n\n- x\n- x\n- end\n';
	const one = '# A\n\n- x\n- end\n';
	await a.dv.save('deck-a', T, two);
	await b.dv.land('deck-a');
	b.dv.edit('deck-a', { base: two, next: '# A\n\n- xy\n- x\n- end\n' });
	b.dv.edit('deck-a', { base: '# A\n\n- xy\n- x\n- end\n', next: one });
	await a.dv.save('deck-a', two, one);
	await b.dv.land('deck-a');
	expect(await text()).toBe(one);
});

it('the deck gets a new history while an edit here waits to be promoted: the edit is in the deck', async () => {
	const { a, b, t } = await sameLine();
	await refused(b);
	await a.dv.dropHistory('deck-a');
	await a.dv.save('deck-a', t, `# New\n${t}`);
	await b.dv.promoteAll();
	b.close();
	const c = await other('ccc', 10, () => false);
	await c.dv.land('deck-a');
	expect(await text()).toBe(`# New\n${t}- same\n`);
});

it('two pages typed in turn, so each file needs the other: a third page hears both', async () => {
	const [a, b, c] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false), await other('ccc', 10, () => false)];
	await c.dv.land('deck-a');
	let t = T;
	for (const [p, l] of [[a, 'a1'], [b, 'b1'], [a, 'a2'], [b, 'b2']] as const) {
		await p.dv.land('deck-a');
		await p.dv.save('deck-a', t, `${t}- ${l}\n`);
		t += `- ${l}\n`;
	}
	expect(await c.dv.hear('deck-a')).toBe(t);
});

it('a closed page typed a line, then typed another on an older text and took it out again: the first line stays', async () => {
	const b = await other('bbb', 9, () => false);
	b.dv.edit('deck-a', { base: T, next: `${T}- b0\n` });
	b.dv.edit('deck-a', { base: T, next: `${T}- b1\n` });
	b.dv.edit('deck-a', { base: `${T}- b1\n`, next: T });
	b.close();
	const a = await other('aaa', 8, () => false);
	await a.dv.land('deck-a');
	expect(await text()).toBe(`${T}- b0\n`);
});

it('words deleted before a page had the doc, then typed again: a page that started from the text without them types on, and they stay', async () => {
	const [full, less] = [`${T}- some words here\n`, `${T}- some here\n`];
	const one = await other('aaa', 7, () => false);
	await one.dv.land('deck-a');
	await one.dv.save('deck-a', T, full);
	const cut = { by: newPageId(), steps: stepsOf(full, less) };
	const two = await other('bbb', 8, () => false);
	two.dv.edit('deck-a', { base: full, next: less, early: { on: { text: full }, runs: [cut], from: sumOf(full) } });
	await two.dv.land('deck-a');
	expect(await text()).toBe(less);
	await two.dv.save('deck-a', less, full);
	const three = await other('ccc', 9, () => false);
	three.dv.edit('deck-a', { base: less, next: `${less}- mine\n`, early: { on: { text: full }, runs: [cut, { by: newPageId(), steps: stepsOf(less, `${less}- mine\n`) }], from: sumOf(less) } });
	await three.dv.land('deck-a');
	expect(await text()).toBe(`${full}- mine\n`);
});

it('a tab that closes mid-save: a tab left open shows its line without an edit or a reload', async () => {
	const page = new EventTarget();
	for (const m of ['addEventListener', 'removeEventListener', 'dispatchEvent'] as const) vi.stubGlobal(m, page[m].bind(page));
	closeTab(me);
	load();
	await decksReady();
	await deckVaultSettled();
	const b = await other('bbb', 9, () => true);
	b.dv.edit('deck-a', { base: T, next: `${T}- b0\n` });
	void b.dv.land('deck-a');
	const key = [...mem.keys()].find((k) => k.includes('-bbb-')) as string;
	dispatchEvent(Object.assign(new Event('storage'), { key, newValue: mem.get(key) }));
	await turns();
	expect(await text(), 'an open tab saves its own').toBe(T);
	b.close();
	await vi.waitFor(async () => expect(await text()).toBe(`${T}- b0\n`), { timeout: 15_000 });
	expect(loadSource('deck-a')).toBe(`${T}- b0\n`);
});

// ── What the version before leaves for a page that stopped in a save: the text, and the hash of what it was typed on ──
const LINE = '- typed last\n';
const LEFT = {
	'startup copy': (of = `${T}${LINE}`, on = T) => mem.set('feybon-studio-boot-src', JSON.stringify({ id: 'deck-a', text: of, base: sumOf(on) })),
	'kept save': (of = `${T}${LINE}`, on = T) => mem.set(UNSAVED_LS, JSON.stringify({ 'deck-a': { text: of, base: sumOf(on), by: 'feybon-tab-gone' } })),
};
/** A page saves the line and stops once `files` of its doc file, stamp and deck.md are written; its records go. */
async function stoppedAfter(files: number) {
	const real = vault.write.bind(vault);
	let n = 0;
	vault.write = ((...a: Parameters<typeof real>) => (n++ < files ? real(...a) : new Promise(() => {}))) as never;
	saveSource('deck-a', `${T}${LINE}`, { fromShell: true });
	await turns(400);
	vault.write = real as never;
	for (const k of [...mem.keys()]) if (/feybon-studio-(typed|early|boot|unsaved)/.test(k)) mem.delete(k);
}
const start = async () => {
	load();
	await decksReady();
	await deckVaultSettled();
	await turns();
	acceptDeckText('deck-a', loadSource('deck-a') ?? '');
};
const type = async (t: string) => {
	saveSource('deck-a', t, { fromShell: true });
	await deckVaultSettled();
};
it('a live session puts a slide back in this browser’s copy, and it is edited at once: it is there once (#4884)', async () => {
	await start();
	const back = `${T}\n---\n\n# Two\n\nBody two.\n`;
	saveSharedCopy('deck-a', back, () => {});
	await type(back.replace('# Two\n', '# Two\n\nA word more.\n'));
	expect(await text()).toBe(back.replace('# Two\n', '# Two\n\nA word more.\n'));
});
// Someone who only views reloads, and the session went on meanwhile (#4710): what the deck was given since the page left stays in it, once.
it.each([
	['another tab typed a line', T, T.replace('- two', '- mine\n- two'), T.replace('- one', '- one, from the host'), '# Alpha\n\n- one, from the host\n- mine\n- two\n'],
	['another tab has the session too, and saved what the host typed', T, T.replace('- two', '- from the host\n- two'), T.replace('- two', '- from the host\n- two'), T.replace('- two', '- from the host\n- two')],
	['the host changed a word, and the deck has the old one', T, T, T.replace('two', 'seven'), T.replace('two', 'seven')],
])('back in a live session after a reload, %s', async (_, left, deck, session, both) => {
	await start();
	await type(deck);
	saveSharedCopy('deck-a', session, () => {}, left);
	await deckVaultSettled();
	expect(await text()).toBe(both);
});
for (const [left, leave] of Object.entries(LEFT)) {
	it.each([0, 1, 2])(`an older version’s ${left}, its save stopped after %i files: the line is there once`, async (files) => {
		await stoppedAfter(files);
		expect(await text()).toBe(T);
		leave();
		await start();
		await type(`${loadSource('deck-a')}- after\n`);
		expect(await text()).toBe(`${T}${LINE}- after\n`);
	});
	it(`an older version’s ${left} with more of a word than its doc file: the word is there once`, async () => {
		await stoppedAfter(1);
		leave(`${T}- typed last, and on\n`);
		await start();
		expect(await text()).toBe(`${T}- typed last, and on\n`);
	});
	it(`an older version’s ${left} typed on a save that got no further than its doc file: both lines are there once`, async () => {
		await stoppedAfter(1);
		leave(`${T}${LINE}- and one more\n`, `${T}${LINE}`);
		await start();
		expect(await text()).toBe(`${T}${LINE}- and one more\n`);
	});
	it(`an older version’s ${left} of a save that had landed: the line, deleted since, stays deleted`, async () => {
		await stoppedAfter(99);
		expect(await text()).toBe(`${T}${LINE}`);
		leave();
		await start();
		expect(lines(loadSource('deck-a') ?? '', '- typed last')).toBe(1);
		expect(
			[...mem.keys()].filter((k) => k.includes('-early-')),
			'it is asked once',
		).toEqual([]);
		await type(T);
		await start();
		await type(T.replace('- one', '- one more'));
		expect(lines(await text(), '- typed last')).toBe(0);
	});
}
it.each([
	['typed on what deck.md has', T, '', 'before'],
	['typed on what deck.md has', T, '', 'once'],
	['that says it is saved', `${T}${LINE}`, '', 'before'],
	['that says it is saved', `${T}${LINE}`, '', 'once'],
	['with a line more', T, '- and one more\n', 'before'],
	['with a line more', T, '- and one more\n', 'once'],
])('an older version’s doc file, and its startup copy %s: a line typed next, and every line is there once', async (_what, on, more, when) => {
	await stoppedAfter(1);
	LEFT['startup copy'](`${T}${LINE}${more}`, on);
	load();
	const shown = loadSource('deck-a') as string;
	acceptDeckText('deck-a', shown);
	if (when === 'once') await decksReady();
	saveSource('deck-a', `${shown}- after\n`, { fromShell: true });
	await decksReady();
	await deckVaultSettled();
	await turns();
	expect(await text()).toBe(`${T}${LINE}${more}- after\n`);
});
it.each(['', '- and one more\n'].flatMap((more) => [1, 2, 3, 4, 5, 6].map((time) => [more, time] as const)))('an older version’s copy (%j more than its doc file, which lands just before this page lists the deck’s files for time %i): every line is there once', async (more, time) => {
	const real = vault.write.bind(vault);
	let late: Parameters<typeof real> | undefined;
	vault.write = ((...a: Parameters<typeof real>) => {
		late ??= a;
		return never();
	}) as never;
	saveSource('deck-a', `${T}${LINE}`, { fromShell: true });
	await turns(400);
	vault.write = real as never;
	expect(late?.[0]).toContain('/pending/');
	for (const k of [...mem.keys()]) if (/feybon-studio-(typed|early|boot|unsaved)/.test(k)) mem.delete(k);
	LEFT['startup copy'](`${T}${LINE}${more}`); // it names the text of the last save that had landed
	const list = vault.list.bind(vault);
	let n = 0;
	vault.list = (async (...a: Parameters<typeof list>) => {
		if (a[0] === deckMetaDir('deck-a') && ++n === time) await real(...(late as Parameters<typeof real>));
		return list(...a);
	}) as never;
	load();
	const shown = loadSource('deck-a') as string;
	acceptDeckText('deck-a', shown);
	saveSource('deck-a', `${shown}- after\n`, { fromShell: true });
	await decksReady();
	await deckVaultSettled();
	await turns();
	vault.list = list as never;
	expect(n).toBeGreaterThanOrEqual(time);
	// This page writes the same doc file next: what the late one held must be in it.
	expect(await text()).toBe(`${T}${LINE}${more}- after\n`);
});
it.each([
	['updates cut short', 'typed', '1 1 a b\n\u0001\u0005\u00ff'],
	['steps on no state', 'early', JSON.stringify({ v: 1, at: 1, sum: '', list: [{ runs: [] }] })],
	['a state that is no base64', 'early', JSON.stringify({ v: 1, at: 1, sum: '', list: [{ on: { head: '%%' }, runs: [{ by: 5, steps: [[0, 0, 'x\n']] }], from: '' }] })],
])('an entry that cannot be read (%s) does not stop its deck from saving', async (_what, kind, raw) => {
	mem.set(`feybon-studio-${kind}-abc-deck-a`, raw);
	await start();
	await type(`${T}${LINE}`);
	expect(await text()).toBe(`${T}${LINE}`);
});
it('an entry of a deck that is not here goes after its 7 days, and not before', async () => {
	const entry = (at: number) => JSON.stringify({ v: 1, at, sum: '', list: [{ on: { text: 'a\n' }, runs: [{ by: 2 ** 33, steps: [[0, 0, 'x\n']] }], from: '' }] });
	mem.set('feybon-studio-early-abc-deck-gone', entry(1));
	mem.set('feybon-studio-early-abd-deck-gone', entry(Date.now()));
	await start();
	expect([...mem.keys()].filter((k) => k.includes('deck-gone'))).toEqual(['feybon-studio-early-abd-deck-gone']);
});

it.each(['text', 'old version’s copy'])('a closed page typed on a text with no known state; saved by the next, deleted there, reopened: stays gone (%s)', async (how) => {
	const T1 = `${T}- a0\n`;
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, T1);
	const b = await other('bbb', 9, () => true);
	if (how === 'text') b.dv.edit('deck-a', { base: T1, next: `${T1}- b1\n` });
	else earlyTyped('zzz', { local: localStorage }).keepOld('deck-a', sumOf(T1), `${T1}- b1\n`);
	b.close();
	const c = await other('ccc', 10, () => false);
	await c.dv.land('deck-a');
	expect(await text()).toBe(`${T1}- b1\n`);
	await c.dv.save('deck-a', `${T1}- b1\n`, T1);
	expect(await text()).toBe(T1);
	c.close();
	const d = await other('ddd', 11, () => false);
	await d.dv.land('deck-a');
	expect(await text()).toBe(T1);
});

it('a closed page’s two edits, one on a text that is nowhere: both go in, once, and the entry goes', async () => {
	const key = 'feybon-studio-early-abc-deck-a';
	const entry = (at: number) =>
		JSON.stringify({
			v: 1,
			at,
			sum: '',
			list: [
				{ on: { text: T }, runs: [{ by: 2 ** 33, steps: [[T.length, 0, '- fits\n']] }], from: '' },
				{ on: { text: 'gone\n' }, runs: [{ by: 2 ** 34, steps: [[0, 0, '- fits nowhere\n']] }], from: '' },
			],
		});
	mem.set(key, entry(Date.now()));
	vi.useFakeTimers({ toFake: ['Date'] });
	onTestFinished(() => void vi.useRealTimers());
	const a = await other('aaa', 8, () => false);
	await a.dv.land('deck-a');
	vi.setSystemTime(Date.now() + 11_000);
	await a.dv.land('deck-a');
	expect(await text()).toBe(`${T}- fits\n- fits nowhere\n`);
	expect(mem.get(key)).toBeUndefined();
});

it('deleted, made again and deleted again: a restore brings back the second deck, with nothing of the first', async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	onTestFinished(() => void vi.useRealTimers());
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, `${T}- first\n`);
	await a.dv.remove('deck-a');
	vi.setSystemTime(Date.now() + 60_000);
	const b = await other('bbb', 9, () => false);
	await b.dv.save('deck-a', '', '# Second\n');
	await b.dv.remove('deck-a');
	vi.setSystemTime(Date.now() + 60_000);
	await b.dv.restore('deck-a');
	const c = await other('ccc', 10, () => false);
	await c.dv.save('deck-a', '# Second\n', '# Second\n- more\n');
	expect(await text()).toBe('# Second\n- more\n');
});

it('a deck begun again and stopped before its stamp: a restore of the old one does not mix the two', async () => {
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, `${T}- first\n`);
	await a.dv.remove('deck-a');
	const b = await other('bbb', 9, (p) => p.endsWith('head.json') || p.endsWith('.md'));
	void b.dv.save('deck-a', '', '# Second\n');
	await turns();
	b.close();
	expect((await vault.list('.feybon/decks/deck-a', { recursive: true })).length).toBeGreaterThan(0);
	const c = await other('ccc', 10, () => false);
	await c.dv.restore('deck-a');
	await c.dv.save('deck-a', `${T}- first\n`, `${T}- first\n- more\n`);
	expect(await text()).toBe(`${T}- first\n- more\n`);
});

it.each(['Decks/', '.feybon/decks/'])('deleted on another device, and typed here while %s moves to the Trash: the line is kept', async (at) => {
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, `${T}- first\n`);
	const remove = vault.remove.bind(vault);
	let saved: Promise<unknown> | undefined;
	vault.remove = async (...x: Parameters<typeof remove>) => {
		if (x[0].startsWith(at)) saved ??= a.dv.save('deck-a', `${T}- first\n`, `${T}- first\n- second\n`);
		await turns(10);
		return remove(...x);
	};
	await a.dv.syncRemove('deck-a');
	await saved;
	expect(await text()).toBe(`${T}- first\n- second\n`);
});
it('deleted on another device while a line typed here is not saved, and this page closed before it is: the next page has the line', async () => {
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, `${T}- first\n`);
	a.dv.edit('deck-a', { base: `${T}- first\n`, next: `${T}- first\n- second\n` });
	await a.dv.syncRemove('deck-a');
	a.close();
	const b = await other('bbb', 9, () => false);
	await b.dv.land('deck-a');
	expect(await text()).toBe(`${T}- first\n- second\n`);
});

it('a deck deleted here with one closed page’s line saved first, and another’s showing only after that: an Undo has both lines', async () => {
	const a = await other('aaa', 8, () => false);
	await a.dv.save('deck-a', T, `${T}- first\n`);
	const head = (await a.dv.headAt('deck-a', `${T}- first\n`)) as string;
	const late = `${EARLY_PREFIX}zzz-deck-a`;
	let shows = false;
	const keys = vi.spyOn(localStorage, 'key').mockImplementation((i) => [...mem.keys()].map((k) => (k === late && !shows ? 'not yet' : k))[i] ?? null);
	for (const page of ['yyy', 'zzz']) {
		const p = earlyTyped(page, { local: localStorage });
		p.know('deck-a', `${T}- first\n`, { on: { head }, runs: [], from: '' });
		p.note('deck-a', `${T}- first\n`, `${T}- first\n- of ${page}\n`);
	}
	const write = vault.write.bind(vault);
	const writes = vi.spyOn(vault, 'write').mockImplementation(async (...x) => {
		const done = await write(...x);
		if (x[0] === 'Decks/deck-a.md') shows = true; // the first line is in the deck, on its way to the Trash
		return done;
	});
	await a.dv.remove('deck-a');
	writes.mockRestore();
	await a.dv.restore('deck-a');
	const deck = await a.dv.land('deck-a');
	keys.mockRestore();
	expect(deck?.split('\n').filter((l) => l.startsWith('- of')).sort()).toEqual(['- of yyy', '- of zzz']);
});

it('a line typed here and in a page that saved it and closed, its record still there: the line is there once, not gone', async () => {
	const [a, b] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false)];
	const on = `${T}- a0\n`;
	await a.dv.save('deck-a', T, on);
	await b.dv.save('deck-a', on, on);
	b.dv.edit('deck-a', { base: on, next: `${on}- same\n` });
	const left = [...mem].filter(([k]) => k.includes('bbb'));
	await b.dv.land('deck-a');
	await b.close();
	for (const [k, v] of left) mem.set(k, v);
	// The copy in the files is the one this page's own goes beside: taken out for it, neither would be left (#4693).
	a.dv.edit('deck-a', { base: on, next: `${on}- same\n` });
	await a.dv.land('deck-a');
	expect(await text()).toBe(`${on}- same\n`);
});
it('deleted on another device, and typed here while that saves what a closed page left: the line is kept', async () => {
	const [a, b] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false)];
	const on = `${T}- a0\n`;
	await a.dv.save('deck-a', T, on);
	b.dv.edit('deck-a', { base: on, next: `${on}- theirs\n` });
	await b.close();
	const read = vault.read.bind(vault);
	let saved: Promise<unknown> | undefined;
	vault.read = (async (...x: Parameters<typeof read>) => {
		saved ??= a.dv.save('deck-a', on, `${on}- mine\n`);
		await turns(10);
		return read(...x);
	}) as never;
	await a.dv.syncRemove('deck-a');
	vault.read = read;
	expect(saved, 'typed while the delete reads').toBeDefined();
	await saved;
	expect(await text()).toContain('- mine\n');
});
it('the same line typed here and saved by another page, then put in the files by the timer: it is there once', async () => {
	const [a, b] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false)];
	const on = `${T}- a0\n`;
	await a.dv.save('deck-a', T, on);
	await b.dv.save('deck-a', on, `${on}- b0\n`);
	b.dv.edit('deck-a', { base: `${on}- b0\n`, next: `${on}- b0\n- same\n` });
	await a.dv.hear('deck-a'); // it shows `- b0`, so what is typed next goes under it
	await a.dv.save('deck-a', `${on}- b0\n`, `${on}- b0\n- same\n`);
	await b.dv.promoteAll();
	expect(await text()).toBe(`${on}- b0\n- same\n`);
});
it('a closed page’s last line shows here late: taking in what shows already does not write over it', async () => {
	const key = `${EARLY_PREFIX}zzz-deck-a`;
	const entry = (steps: Step[]) => JSON.stringify({ v: 1, at: Date.now(), sum: '', list: [{ on: { text: T }, runs: [{ by: 2 ** 40, steps }], from: sumOf(T) }] });
	const [one, two]: Step[] = [[T.length, 0, '- one more\n'], [T.length + 11, 0, '- the last\n']];
	mem.set(key, entry([one, two]));
	const seen = vi.spyOn(localStorage, 'getItem').mockImplementation((k) => (k === key ? entry([one]) : (mem.get(k) ?? null)));
	const a = await other('aaa', 8, () => false);
	expect(await a.dv.land('deck-a')).toBe(`${T}- one more\n`);
	seen.mockRestore();
	a.close();
	const b = await other('bbb', 9, () => false);
	expect(await b.dv.land('deck-a')).toBe(`${T}- one more\n- the last\n`);
});

it('a line heard here once its file was folded away, then deleted here: it stays deleted, also when the deck read so before', async () => {
	const [a, b] = [await other('aaa', 8, () => false), await other('bbb', 9, () => false)];
	await a.dv.save('deck-a', T, `${T}- zero\n`);
	await b.dv.save('deck-a', `${T}- zero\n`, `${T}- zero\n- one more\n`);
	await a.dv.hear('deck-a');
	await b.dv.save('deck-a', `${T}- zero\n- one more\n`, T);
	await b.dv.save('deck-a', T, `${T}- later\n`);
	await b.dv.promoteAll(); // b's file is gone, and what it held is in another
	expect(await a.dv.hear('deck-a')).toBe(`${T}- later\n`);
	await a.dv.save('deck-a', `${T}- later\n`, T);
	expect(await text()).toBe(T);
});

// ── A new deck whose text is still in its localStorage key: the vault was slow to open, and two tabs have typed in it ──
/** This tab has deck A open from its key and typed `a1`; another tab then typed `b1` over that, in the same key. */
async function twoInOneKey(listens = true) {
	mem.clear();
	vault = await openMemoryVault();
	pinStudioVault(vault as never);
	load();
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: 'deck-a', title: 'A', builtin: false }]));
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(T));
	saveActiveDeck('deck-a', 0);
	let shown = deckSourceFor({ id: 'deck-a' } as never);
	if (listens)
		onTestFinished(
			onDeckMerged(({ from, text: t }) => {
				if (shown !== from) return;
				shown = t;
				acceptDeckText('deck-a', t);
			}),
		);
	const type = (t: string) => {
		shown = t;
		saveSource('deck-a', t, { fromShell: true });
	};
	type(`${T}- a1\n`);
	mem.set(SRC_PREFIX + 'deck-a', JSON.stringify(`${T}- a1\n- b1\n`));
	return { shown: () => shown, type };
}
it('this tab moves the deck into the vault: it shows the other tab’s line, and its next save keeps it', async () => {
	const tab = await twoInOneKey();
	await moveDecksIntoVault({ pack: async () => new Blob(['z']) });
	expect(tab.shown()).toBe(`${T}- a1\n- b1\n`);
	tab.type(`${tab.shown()}- a2\n`);
	await deckVaultSettled();
	expect(await text()).toBe(`${T}- a1\n- b1\n- a2\n`);
});
it('this tab moves the deck, and types on before its editor hears of it: the other tab’s line stays', async () => {
	const tab = await twoInOneKey(false);
	await moveDecksIntoVault({ pack: async () => new Blob(['z']) });
	tab.type(`${T}- a1\n- a2\n`);
	await deckVaultSettled();
	expect((await text()).match(/- [ab]\d/g)?.sort()).toEqual(['- a1', '- a2', '- b1']);
});
it('typed on in the key before the vault opens: the other tab’s line stays, and this editor shows it', async () => {
	const tab = await twoInOneKey();
	tab.type(`${T}- a1\n- a2\n`);
	expect(tab.shown()).toBe(`${T}- a1\n- b1\n- a2\n`);
	tab.type(`${tab.shown()}- a3\n`);
	expect(loadSource('deck-a')).toBe(`${T}- a1\n- b1\n- a2\n- a3\n`);
});
it('a new deck made here, before the vault opens: the line another tab types in its key stays', () => {
	mem.clear();
	resetShelfForTests();
	const id = createDeck('New', '# New\n').id;
	saveActiveDeck(id, 0);
	mem.set(SRC_PREFIX + id, JSON.stringify('# New\n- b1\n'));
	saveSource(id, '# New\n- a1\n', { fromShell: true });
	mem.set(SRC_PREFIX + id, JSON.stringify('# New\n- b1\n- a1\n- b2\n'));
	saveSource(id, '# New\n- a1\n- a2\n', { fromShell: true });
	expect(loadSource(id)).toBe('# New\n- b1\n- a1\n- b2\n- a2\n');
});
it('one tab, an imported deck with Windows line breaks: its first edit is saved as it is', () => {
	mem.clear();
	resetShelfForTests();
	const id = createDeck('New', '# New\r\n\r\n- one\r\n').id;
	saveActiveDeck(id, 0);
	saveSource(id, '# New\n\n- one\n- a1\n', { fromShell: true });
	expect(loadSource(id)).toBe('# New\n\n- one\n- a1\n');
});
it('the same deck, moved into the vault before its first edit: the edit is there once', async () => {
	mem.clear();
	resetShelfForTests();
	const id = createDeck('New', '# New\r\n\r\n- one\r\n').id;
	saveActiveDeck(id, 0);
	await moveDecksIntoVault({ pack: async () => new Blob(['z']) });
	saveSource(id, '# New\n\n- one\n- a1\n', { fromShell: true });
	await deckVaultSettled();
	expect(await new DeckVault({ vault, slot: 8 }).readDeck(id)).toBe('# New\n\n- one\n- a1\n');
});
it('another tab moves the deck, and this one types on before its editor hears of it: the other tab’s line stays', async () => {
	const tab = await twoInOneKey(false);
	await decksReady();
	const o = await other('ooo', 13, () => false);
	const both = `${T}- a1\n- b1\n`;
	await o.dv.moveIn('deck-a', both);
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: 'deck-a', title: 'A', builtin: false, vault: true }]));
	mem.delete(SRC_PREFIX + 'deck-a');
	tab.type(`${T}- a1\n- a2\n`);
	await deckVaultSettled();
	expect((await text()).match(/- [ab]\d/g)?.sort()).toEqual(['- a1', '- a2', '- b1']);
});

// ── A deck with no file yet, whose page closed before its first save: its record is all there is ──
const NEW = '# New\n\n- typed first\n';
/** A listed deck `id` with no file; each of `pages` typed its texts in turn, from the first one on, and closed. */
const unsaved = (id: string, pages: Record<string, string[]>) => {
	mem.set('feybon-studio-deck-index', JSON.stringify([...JSON.parse(mem.get('feybon-studio-deck-index') as string), { id, title: 'New', builtin: false, vault: true }]));
	for (const [page, texts] of Object.entries(pages)) {
		const early = earlyTyped(page, { local: localStorage });
		for (const [i, t] of texts.slice(1).entries()) early.note(id, texts[i], t);
	}
};
it.each([
	['a new deck', ['', NEW, `${NEW}- typed next\n`], ['- typed first', '- typed next']],
	['a built-in deck', [T, `${T}- a1\n`, `${T}- a1\n- a2\n`], ['- one', '- two', '- a1', '- a2']],
])('%s, closed before its first save, is there in the next page, each line once, and again after a reload', async (_, texts, want) => {
	unsaved('deck-n', { gone: texts });
	for (let i = 0; i < 2; i++) {
		load();
		await decksReady();
		await deckVaultSettled();
		expect(loadSource('deck-n')).toBe(texts[texts.length - 1]);
		expect(want.map((l) => lines(loadSource('deck-n') as string, l))).toEqual(want.map(() => 1));
		expect(await text('deck-n')).toBe(loadSource('deck-n'));
	}
});
it('a built-in deck typed in by two pages that both closed before a first save: both lines are there', async () => {
	unsaved('deck-n', { one: [T, `${T}- a1\n`], two: [T, `${T}- b1\n`] });
	load();
	await decksReady();
	await deckVaultSettled();
	expect((await text('deck-n')).match(/- .+/g)?.sort()).toEqual(['- a1', '- b1', '- one', '- two']);
});
it('a deck that is not listed (deleted) is not made again from a closed page’s record', async () => {
	const index = mem.get('feybon-studio-deck-index') as string;
	unsaved('deck-n', { gone: ['', NEW] });
	mem.set('feybon-studio-deck-index', index);
	load();
	await decksReady();
	await deckVaultSettled();
	await expect(text('deck-n')).rejects.toThrow();
	expect(loadSource('deck-n')).toBeNull();
});

it('a deck deleted while a closed page’s record of it lands is not taken for a deck on the list: Deleted keeps its name', async () => {
	unsaved('deck-n', { gone: ['', NEW] });
	load();
	await decksReady();
	expect(stageDeckDelete('deck-n')).toBe(true);
	await deckVaultSettled();
	expect(await text('deck-n'), 'the landing ran').toBe(NEW);
	expect(shelfInternals.isVaultDeck('deck-n')).toBe(false);
	expect(stagedDecks().map((d) => d.name)).toEqual(['New']);
});

// ── Any order of what a person does here, another tab's saves, hiding, a delete and its Undo, with slow or refused writes ──
/** This page on a vault whose every step waits for `step`, with the shell's part played by `ed`, the editor's text. */
async function slowPage() {
	const steps: ((full: boolean) => void)[] = [];
	const mine = new Map<string, number>();
	let slow = false;
	const slowly = (op: 'list' | 'read' | 'nextSeq' | 'write' | 'remove') => ({
		value: async (...a: unknown[]) => {
			// biome-ignore lint/suspicious/noExplicitAny: five methods, passed through as they are.
			const run = () => (vault as any)[op](...a);
			const writes = op === 'write' || op === 'remove';
			const full = slow && (await new Promise<boolean>((go) => steps.push(go)));
			if (full && writes) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
			const at = writes ? (a[0] as string) : '';
			mine.set(at, (mine.get(at) ?? 0) + 1);
			try {
				return await run();
			} finally {
				mine.set(at, (mine.get(at) ?? 1) - 1);
			}
		},
	});
	const watch: VaultHandle['watch'] = (fn) => vault.watch((all) => fn(all.filter((c) => !mine.get(c.path)).map((c) => ({ ...c, origin: 'remote' }))));
	pinStudioVault(Object.create(vault, { list: slowly('list'), read: slowly('read'), nextSeq: slowly('nextSeq'), write: slowly('write'), remove: slowly('remove'), watch: { value: watch } }));
	load();
	await decksReady();
	await deckVaultSettled();
	slow = true;
	const on = { deck: 'deck-a', ed: loadSource('deck-a') as string, saved: loadSource('deck-a') as string };
	const save = () => {
		saveSource(on.deck, on.ed, { fromShell: true });
		on.saved = on.ed;
	};
	const off = onDeckMerged(({ deckId, from, text: t }) => {
		if (deckId !== on.deck) return;
		if (on.ed !== t && on.ed !== from) return save();
		on.ed = on.saved = t;
		acceptDeckText(deckId, t);
	});
	const step = async (full = false) => {
		steps.shift()?.(full);
		await turns(3);
	};
	return {
		on,
		save,
		step,
		off,
		leave: () => on.ed !== on.saved && save(),
		open: (deck: string) => {
			saveActiveDeck(deck, 0);
			Object.assign(on, { deck, ed: loadSource(deck), saved: loadSource(deck) });
		},
		idle: async () => {
			for (let quiet = 0; quiet < 4; quiet++) {
				await turns(12);
				if (steps.length) quiet = -1;
				while (steps.length) steps.shift()?.(false);
			}
		},
	};
}
const show = (state: string) => {
	doc.visibilityState = state;
	doc.dispatchEvent(new Event('visibilitychange'));
};
it.each([...Array(12).keys()])('a line another tab saves while this deck is deleted shows after the Undo, %s steps later', async (n) => {
	await twoDecks();
	const p = await slowPage();
	stageDeckDelete('deck-a');
	const { dv } = await other('bbb', 9, () => false);
	await dv.save('deck-a', T, `${T}- b1\n`);
	for (let i = 0; i < n; i++) await p.step();
	restoreDeckDelete('deck-a');
	p.open('deck-a');
	await p.idle();
	expect(p.on.ed).toBe(`${T}- b1\n`);
	p.off();
});
/** 1047 and 10133 each brought a deleted line back before its fix (#4693). `ORDERS=3000 ORDERS_FROM=0` runs others. */
const FROM = Number(process.env.ORDERS_FROM ?? 1040);
const ORDERS = [10133, ...Array.from({ length: Number(process.env.ORDERS ?? 120) }, (_, i) => FROM + i)];
it.each([false, true])('no order of events loses a typed line, brings a deleted one back or leaves the screen behind the store (writes refused at times: %s)', async (refusing) => {
	const bad: string[] = [];
	for (const seed of ORDERS) {
		const r = random(seed * 2 + (refusing ? 1 : 0) + 991);
		stopTimers();
		mem.clear();
		held = new Map();
		vault = await openMemoryVault();
		await twoDecks();
		const p = await slowPage();
		const { on } = p;
		const b = await other('bbb', 9, () => false);
		const typed: Record<string, Set<string>> = { 'deck-a': new Set(), 'deck-b': new Set() };
		const cut: typeof typed = { 'deck-a': new Set(), 'deck-b': new Set() };
		let theirs: Promise<unknown> = Promise.resolve();
		let waits = 0;
		let staged = false;
		const undo = () => {
			restoreDeckDelete(on.deck);
			p.open(on.deck);
			staged = false;
		};
		for (let i = 0; i < 80; i++) {
			const x = r();
			if (staged && x < 0.4) undo();
			else if (staged) await p.step();
			else if (x < 0.15) {
				on.ed += `- a${i}\n`;
				typed[on.deck].add(`- a${i}`);
			} else if (x < 0.19) {
				const all = on.ed.split('\n').filter((l) => /^- [ab]\d/.test(l));
				const gone = all[Math.floor(r() * all.length)];
				if (!gone) continue;
				on.ed = on.ed.replace(`${gone}\n`, '');
				typed[on.deck].delete(gone);
				cut[on.deck].add(gone);
			} else if (x < 0.34) p.save();
			else if (x < 0.44 && waits < 2) {
				const id = r() < 0.7 ? 'deck-a' : 'deck-b';
				typed[id].add(`- b${i}`);
				waits++;
				theirs = theirs.then(async () => {
					const base = (await b.dv.hear(id)) as string;
					await b.dv.save(id, base, `${base}- b${i}\n`);
					waits--;
				});
			} else if (x < 0.48) {
				p.leave();
				show('hidden');
				for (let n = 0; n < 3; n++) await p.step();
				show('visible');
			} else if (x < 0.53) {
				p.leave();
				p.open(on.deck === 'deck-a' ? 'deck-b' : 'deck-a');
			} else if (x < 0.55) {
				p.leave();
				stageDeckDelete(on.deck);
				staged = true;
			} else for (let n = 1 + Math.floor(r() * 6); n > 0; n--) await p.step(refusing && r() < 0.03);
			await turns(2);
		}
		if (staged) undo();
		p.leave();
		await p.idle();
		await theirs;
		await p.idle();
		show('visible');
		await p.idle();
		for (const id of ['deck-a', 'deck-b']) {
			const now = await text(id);
			for (const l of typed[id]) if (lines(now, l) !== 1) bad.push(`${seed}: ${id} "${l}" x${lines(now, l)}`);
			for (const l of cut[id]) if (lines(now, l)) bad.push(`${seed}: ${id} "${l}" was deleted and is back`);
			if ((id === on.deck ? on.ed : loadSource(id)) !== now) bad.push(`${seed}: ${id} shows another text than it saved`);
		}
		p.off();
	}
	expect(bad).toEqual([]);
}, 600_000);
