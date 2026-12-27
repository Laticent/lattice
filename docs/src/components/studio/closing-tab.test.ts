// @vitest-environment node
// What a tab leaves when it closes before its save lands (#4617, deck-shelf-io `leaveText` and `takeLeft`). Each tab
// runs its own copy of the store, bundled once, over one storage, one vault and one set of Web Locks, as two browser tabs
// are. (Vitest's module reset cannot give two live copies: the store's later `import()` calls reach the newest one.) A
// closed tab's locks are freed, and every vault call it still makes fails, wherever its save had got to.
import 'fake-indexeddb/auto';
import path from 'node:path';
import { build } from 'esbuild';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryBlobs, memoryIndex, memoryLocks, openVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { dropCheckpoints } from './checkpoint-store';
import { DeckVault } from './deck-vault';

const mem = installMemoryStorage();
const ID = 'deck-a';
const START = '# Alpha\n\n- one\n- two\n';
const LABEL = 'Text from a closed tab';
const DAY = 24 * 60 * 60 * 1000;

/** Web Locks for every tab: exclusive, in order, freed when the work ends or the tab that asked closes. */
function webLocks() {
	const held = new Map<string, () => void>();
	const line = new Map<string, (() => void)[]>();
	const free = (name: string) => {
		held.delete(name);
		line.get(name)?.shift()?.();
	};
	const names: string[] = [];
	return {
		names,
		free,
		request(name: string, a: unknown, b?: unknown): Promise<unknown> {
			const fn = (b ?? a) as (lock: unknown) => unknown;
			names.push(name);
			if (held.has(name) && (a as { ifAvailable?: boolean }).ifAvailable) return Promise.resolve(fn(null));
			return new Promise((resolve, reject) => {
				const go = () => {
					held.set(name, go);
					Promise.resolve().then(() => fn({ name })).then(resolve, reject).finally(() => held.get(name) === go && free(name));
				};
				if (held.has(name)) line.set(name, [...(line.get(name) ?? []), go]);
				else go();
			});
		},
		query: async () => ({ held: [...held.keys()].map((name) => ({ name })) }),
	};
}

const HERE = import.meta.dirname;
let code = '';
beforeAll(async () => {
	const contents = `export * as store from './studio-store'; export * as versions from './checkpoint-store'; export { pinStudioVault } from './media-vault';`;
	const out = await build({ stdin: { contents, resolveDir: HERE, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'tab', platform: 'browser', tsconfig: path.join(HERE, '../../../tsconfig.json'), jsx: 'automatic', logLevel: 'error', define: { 'import.meta.env': '{}', 'globalThis.navigator': 'navigator' }, loader: { '.md': 'text', '.css': 'text' } });
	code = `${out.outputFiles[0].text}\nreturn tab;`;
});
type Page = { store: typeof import('./studio-store'); versions: typeof import('./checkpoint-store'); pinStudioVault: typeof import('./media-vault').pinStudioVault };
/** One tab's own `sessionStorage`: the store keeps this tab's startup copy there. */
function tabStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
	const own = new Map<string, string>();
	return { getItem: (k) => own.get(k) ?? null, setItem: (k, v) => void own.set(k, String(v)), removeItem: (k) => void own.delete(k) };
}
/** The store as a page of its own: its own `document`, page events and module state. */
function runPage(page: EventTarget, doc: EventTarget & { visibilityState: string }): Page {
	const own = {
		addEventListener: page.addEventListener.bind(page),
		removeEventListener: page.removeEventListener.bind(page),
		document: doc,
		window: page,
		navigator: { locks },
		sessionStorage: tabStorage(),
	};
	return new Function(...Object.keys(own), code)(...Object.values(own)) as Page;
}

type Tab = Page & { hide: () => void; /** Hold this deck's vault writes until the call it returns. */ pauseWrites: () => () => void; saved: (id: string) => Promise<string | null>; page: EventTarget; close: () => Promise<void>; type: (line: string) => void; text: () => string; lock: string };
let locks: ReturnType<typeof webLocks>;
let shared: { blobs: ReturnType<typeof memoryBlobs>; index: ReturnType<typeof memoryIndex>; locks: ReturnType<typeof memoryLocks> };
let open: Tab[];
let run = 0;

/** Another page on the deck, once it has read the vault. */
async function openTab(): Promise<Tab> {
	const page = new EventTarget();
	const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
	const own = runPage(page, doc);
	const { store } = own;
	const handle = await openVault({ ...shared, channel: new BroadcastChannel(`closing-tab-${run}`) });
	let gone = false;
	let paused: Promise<void> | null = null;
	const vault = new Proxy(handle, {
		get(t, k) {
			const v = Reflect.get(t, k);
			if (typeof v !== 'function') return v;
			if (k === 'write') return async (...args: unknown[]) => {
				if (paused && String(args[0]).includes(ID)) await paused;
				if (gone) throw new Error('the tab is closed');
				return v.apply(t, args);
			};
			return (...args: unknown[]) => (gone && k !== 'close' ? Promise.reject(new Error('the tab is closed')) : v.apply(t, args));
		},
	}) as VaultHandle;
	own.pinStudioVault(vault as never);
	const before = locks.names.length;
	store.loadSource(ID); // first, as the Studio does: it puts the startup copy on the shelf
	store.saveActiveDeck(ID, 0);
	await store.decksReady();
	const text = () => store.loadSource(ID) ?? '';
	const tab: Tab = {
		...own,
		page,
		pauseWrites() {
			let resume!: () => void;
			paused = new Promise<void>((done) => {
				resume = done;
			});
			return resume;
		},
		saved: (id) => new DeckVault({ vault: handle, slot: 7 }).readDeck(id),
		hide() {
			doc.visibilityState = 'hidden';
			doc.dispatchEvent(new Event('visibilitychange'));
		},
		text,
		lock: locks.names.slice(before).find((n) => n.startsWith('feybon-tab-')) ?? '',
		type: (line) => void store.saveSource(ID, `${text()}${line}\n`, { fromShell: true }),
		async close() {
			open = open.filter((t) => t !== tab);
			page.dispatchEvent(new Event('pagehide')); // the order a closing tab fires them in
			tab.hide();
			gone = true;
			await handle.close?.();
			locks.free(tab.lock);
			const key = store.LEFT_PREFIX + tab.lock;
			for (const other of open) other.page.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: mem.get(key) ?? null }));
		},
	};
	open.push(tab);
	return tab;
}
/** Every open tab's saves are done, with what it took from a closed one. */
async function settleAll(): Promise<void> {
	for (let i = 0; i < 3; i++) {
		for (const t of open) await t.store.deckVaultSettled();
		await new Promise((r) => setTimeout(r));
	}
}
/** The deck as the vault holds it, and the versions kept, read by a page opened after everything settled. */
async function outcome() {
	await settleAll();
	const next = await openTab();
	await next.store.deckVaultSettled();
	await next.versions.hydrateDeckCheckpoints(ID);
	return { tab: next, deck: next.text(), versions: next.store.loadCheckpoints(ID), records: [...mem.keys()].filter((k) => k.startsWith(next.store.LEFT_PREFIX)) };
}
const count = (text: string, line: string) => text.split('\n').filter((l) => l === line).length;

beforeEach(async () => {
	mem.clear();
	run++;
	open = [];
	locks = webLocks();
	shared = { blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() };
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: ID, title: 'Alpha', builtin: false, vault: true }]));
	const seed = await openVault({ ...shared });
	await new DeckVault({ vault: seed, slot: 9 }).save(ID, '', START);
	await seed.close?.();
	await dropCheckpoints(ID);
});
afterEach(async () => {
	for (const t of open) await t.store.deckVaultSettled();
});

describe('a tab that closes before its save lands', () => {
	it('a tab still open takes the line into the deck and shows it', async () => {
		const [a, b] = [await openTab(), await openTab()];
		a.type('- from A');
		await a.close();
		await vi.waitFor(() => expect(b.text()).toBe(`${START}- from A\n`));
		b.type('- from B');
		const { deck, versions, records } = await outcome();
		expect(deck).toBe(`${START}- from A\n- from B\n`);
		expect(versions).toEqual([]);
		expect(records).toEqual([]);
	});

	it('a deck that changed in the same moment keeps the line in Version history, under a name a person can read', async () => {
		const [a, b] = [await openTab(), await openTab()];
		b.type('- from B');
		await b.store.deckVaultSettled();
		mem.set(a.store.LEFT_PREFIX + 'feybon-tab-gone', JSON.stringify({ id: ID, text: `${START}- from A\n`, base: a.store.shelfInternals.fnv(START), at: Date.now() }));
		const { deck, versions, records } = await outcome();
		expect(deck).toBe(`${START}- from B\n`);
		expect(versions.map((v) => [v.label, v.source])).toEqual([[LABEL, `${START}- from A\n`]]);
		expect(records).toEqual([]);
	});

	it('a save cut off between the deck history and deck.md still shows its line', async () => {
		const [a, b] = [await openTab(), await openTab()];
		const own = new DeckVault({ vault: await openVault({ ...shared }), slot: 8 });
		// The history takes the edit, then the tab is gone before `deck.md` is written.
		(own as unknown as { writeReadable: () => Promise<void> }).writeReadable = () => Promise.reject(new Error('the tab is closed'));
		await own.save(ID, START, `${START}- from A\n`).catch(() => {});
		const key = `${a.store.LEFT_PREFIX}feybon-tab-gone`;
		mem.set(key, JSON.stringify({ id: ID, text: `${START}- from A\n`, base: a.store.shelfInternals.fnv(START), at: Date.now() }));
		b.page.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: mem.get(key) }));
		await vi.waitFor(() => expect(b.text()).toBe(`${START}- from A\n`));
		expect((await outcome()).deck).toBe(`${START}- from A\n`);
	});

	it('a save that lands leaves no record behind', async () => {
		const a = await openTab();
		a.hide(); // hidden, not closed
		a.type('- from A');
		expect([...mem.keys()].filter((k) => k.startsWith(a.store.LEFT_PREFIX))).toHaveLength(1);
		await a.store.deckVaultSettled();
		expect([...mem.keys()].filter((k) => k.startsWith(a.store.LEFT_PREFIX))).toEqual([]);
	});

	it("another deck's save landing in a hidden tab leaves the record alone", async () => {
		const a = await openTab();
		const resume = a.pauseWrites();
		a.hide();
		a.type('- from A');
		const ids = () => [...mem].filter(([k]) => k.startsWith(a.store.LEFT_PREFIX)).map(([, v]) => JSON.parse(v).id);
		expect(ids()).toEqual([ID]);
		a.store.saveSource('deck-other', '# Other\n');
		await vi.waitFor(async () => expect(await a.saved('deck-other')).toBe('# Other\n'));
		await new Promise((r) => setTimeout(r)); // the landing's own bookkeeping, queued before this
		expect(ids()).toEqual([ID]);
		resume();
		await a.store.deckVaultSettled();
		expect(ids()).toEqual([]);
	});

	it('typing before the page that follows has read the deck keeps the cut-off line', async () => {
		const a = await openTab();
		a.type('- from A');
		await a.close();
		const { deck, versions } = await outcome();
		expect(deck).toBe(`${START}- from A\n`);
		expect(versions).toEqual([]);
	});

	it('storage that is full: the close throws nothing, and the other tab goes on saving', async () => {
		const [a, b] = [await openTab(), await openTab()];
		const real = localStorage.setItem;
		localStorage.setItem = (k: string, v: string) => {
			if (k.startsWith(a.store.LEFT_PREFIX)) throw new DOMException('quota', 'QuotaExceededError');
			real(k, v);
		};
		a.type('- from A');
		await a.close();
		localStorage.setItem = real;
		b.type('- from B');
		expect(count((await outcome()).deck, '- from B')).toBe(1);
	});

	it('a deck deleted in the other tab does not come back, and its record goes', async () => {
		const [a, b] = [await openTab(), await openTab()];
		a.type('- from A');
		b.store.deleteDeck(ID);
		await a.close();
		await b.store.deckVaultSettled();
		const next = await openTab();
		expect(next.store.loadDeckList().some((d) => d.id === ID)).toBe(false);
		await vi.waitFor(() => expect([...mem.keys()].filter((k) => k.startsWith(b.store.LEFT_PREFIX))).toEqual([]));
	});

	it('Delete everything removes the records', async () => {
		const a = await openTab();
		mem.set(a.store.LEFT_PREFIX + 'x', '{}');
		a.store.clearAllDecks();
		expect(mem.has(a.store.LEFT_PREFIX + 'x')).toBe(false);
	});

	it('keeps at most 16 records, and lets one nothing could use go after 7 days', async () => {
		const a = await openTab();
		const keys = () => [...mem.keys()].filter((k) => k.startsWith(a.store.LEFT_PREFIX));
		// A deck still in its old key is not in the vault to save to, so its records wait.
		mem.set('feybon-studio-deck-index', JSON.stringify([...JSON.parse(mem.get('feybon-studio-deck-index') as string), { id: 'deck-old', title: 'Old', builtin: false }]));
		mem.set(`${a.store.SRC_PREFIX}deck-old`, JSON.stringify('# Old\n'));
		for (let i = 0; i < 16; i++) mem.set(`${a.store.LEFT_PREFIX}t${i}`, JSON.stringify({ id: 'deck-old', text: `# Old\n- ${i}\n`, at: Date.now() - (i < 4 ? 8 : 6) * DAY }));
		a.type('- from A');
		await a.close();
		expect(keys()).toHaveLength(16);
		await openTab();
		await vi.waitFor(() => expect(keys()).toHaveLength(12));
	});
});

/** Small seeded generator (mulberry32), so a red seed replays. */
function random(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
describe('two tabs, typing and closing in a random order', () => {
	it.each(Array.from({ length: 60 }, (_, i) => i + 1 + Number(process.env.SEED_FROM ?? 0)))('seed %i: no line is lost, none is doubled, none is left behind', async (seed) => {
		const rnd = random(seed);
		const typed: string[] = [];
		await openTab();
		await openTab();
		for (let step = 0; step < 10; step++) {
			const tab = open[Math.floor(rnd() * open.length)];
			const roll = rnd();
			if (roll < 0.6) {
				const line = `- line ${step}`;
				typed.push(line);
				tab.type(line);
			} else if (roll < 0.85) {
				await tab.close();
				if (open.length < 2) {
					// The tab still open finishes its saves first. A tab that opens while another is saving starts from that tab's
					// unsaved text and saves it a second time: #4618, a fault of its own, not of what a closing tab leaves.
					await settleAll();
					await openTab();
				}
			} else await tab.store.deckVaultSettled();
			for (let i = Math.floor(rnd() * 30); i > 0; i--) await Promise.resolve();
		}
		if (rnd() < 0.5) await Promise.all(open.map((t) => t.close()));
		const { deck, versions, records } = await outcome();
		for (const line of typed) {
			expect(count(deck, line), `${line} in\n${deck}`).toBeLessThanOrEqual(1);
			expect(count(deck, line) + versions.filter((v) => count(v.source, line)).length, `${line} in the deck or a version\n${deck}`).toBeGreaterThan(0);
		}
		expect(records).toEqual([]);
	});
});
