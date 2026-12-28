// @vitest-environment node
// Two tabs opened on one saved deck, typed in before each has read the vault or before its editor listens for the other
// (#4618). Each tab runs its own copy of the store and the shell's own listener (deck-shelf-shell `startShelf`) over one
// storage, one vault and one set of Web Locks, as two browser tabs do. Its editor keeps its own text.
import 'fake-indexeddb/auto';
import path from 'node:path';
import { build } from 'esbuild';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { memoryBlobs, memoryIndex, memoryLocks, openVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { dropCheckpoints } from './checkpoint-store';
import { DeckVault } from './deck-vault';

const mem = installMemoryStorage();
const ID = 'deck-a';
const START = '# Alpha\n\n## S1\n\nx\n\n## S2\n\ny\n';

/** Web Locks shared by every tab: exclusive, in order, freed when the work ends or the tab that asked closes. */
function webLocks() {
	type Ask = { name: string; tab: object; run: () => void };
	const held = new Map<string, Ask>();
	let line: Ask[] = [];
	const next = (name: string) => {
		held.delete(name);
		const ask = line.find((a) => a.name === name);
		if (!ask) return;
		line = line.filter((a) => a !== ask);
		ask.run();
	};
	const forTab = (tab: object) => ({
		request(name: string, a: unknown, b?: unknown): Promise<unknown> {
			const fn = (b ?? a) as (lock: unknown) => unknown;
			const { ifAvailable, signal } = (b ? a : {}) as { ifAvailable?: boolean; signal?: AbortSignal };
			if (held.has(name) && ifAvailable) return Promise.resolve(fn(null));
			return new Promise((resolve, reject) => {
				if (signal?.aborted) return reject(signal.reason);
				const ask: Ask = {
					name,
					tab,
					run() {
						held.set(name, ask);
						Promise.resolve()
							.then(() => fn({ name }))
							.then(resolve, reject)
							.finally(() => held.get(name) === ask && next(name));
					},
				};
				signal?.addEventListener('abort', () => {
					if (!line.includes(ask)) return;
					line = line.filter((x) => x !== ask);
					reject(signal.reason);
				});
				if (held.has(name)) line.push(ask);
				else ask.run();
			});
		},
		query: async () => ({ held: [...held.keys()].map((name) => ({ name })) }),
	});
	const close = (tab: object) => {
		line = line.filter((a) => a.tab !== tab);
		for (const [name, a] of [...held]) if (a.tab === tab) next(name);
	};
	return { forTab, close };
}

const HERE = import.meta.dirname;
let code = '';
beforeAll(async () => {
	const contents = `export * as store from './studio-store'; export * as versions from './checkpoint-store'; export { pinStudioVault } from './media-vault'; export { startShelf } from './deck-shelf-shell';`;
	const out = await build({ stdin: { contents, resolveDir: HERE, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'tab', platform: 'browser', tsconfig: path.join(HERE, '../../../tsconfig.json'), jsx: 'automatic', logLevel: 'error', define: { 'import.meta.env': '{}', 'globalThis.navigator': 'navigator' }, loader: { '.md': 'text', '.css': 'text' } });
	code = `${out.outputFiles[0].text}\nreturn tab;`;
});
type Page = { store: typeof import('./studio-store'); versions: typeof import('./checkpoint-store'); pinStudioVault: typeof import('./media-vault').pinStudioVault; startShelf: typeof import('./deck-shelf-shell').startShelf };
/** One tab's own `sessionStorage`: the store keeps this tab's startup copy there. */
function tabStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
	const own = new Map<string, string>();
	return { getItem: (k) => own.get(k) ?? null, setItem: (k, v) => void own.set(k, String(v)), removeItem: (k) => void own.delete(k) };
}
const pages = new Set<EventTarget>();
/** `localStorage`, which tells every other page of a change, a task later, as a browser does. */
function storageOf(page: EventTarget): Storage {
	const tell = (key: string, oldValue: string | null, newValue: string | null) => {
		if (oldValue === newValue) return;
		for (const other of pages) if (other !== page) setImmediate(() => pages.has(other) && other.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue })));
	};
	const over: Partial<Storage> = {
		setItem(key, value) {
			const was = mem.get(key) ?? null;
			localStorage.setItem(key, value);
			tell(key, was, String(value));
		},
		removeItem(key) {
			const was = mem.get(key) ?? null;
			localStorage.removeItem(key);
			tell(key, was, null);
		},
	};
	return new Proxy(localStorage, { get: (t, k) => Reflect.get(over, k) ?? Reflect.get(t, k) });
}
/** The store as a page of its own: its own `document`, page events and module state. */
function runPage(page: EventTarget, doc: EventTarget & { visibilityState: string }): Page {
	const own = {
		addEventListener: page.addEventListener.bind(page),
		removeEventListener: page.removeEventListener.bind(page),
		document: doc,
		window: page,
		navigator: { locks: locks.forTab(page) },
		sessionStorage: tabStorage(),
		localStorage: storageOf(page),
	};
	return new Function(...Object.keys(own), code)(...Object.values(own)) as Page;
}


type Ed = Page & { n: string; src: () => string; type: (line: string) => void; edit: (from: string, to: string | null) => void; save: () => void; attach: () => void; attached: () => boolean; handle: VaultHandle; close: () => Promise<void>; /** Its vault work waits until the returned call, or its writes fail until then. */ stall: (how: 'wait' | 'fail') => () => void };
let locks: ReturnType<typeof webLocks>;
let shared: { blobs: ReturnType<typeof memoryBlobs>; index: ReturnType<typeof memoryIndex>; locks: ReturnType<typeof memoryLocks> };
let eds: Ed[]; let run = 0;
const tick = async (n: number) => { for (let i = 0; i < n; i++) await (i % 4 === 3 ? new Promise((r) => setImmediate(r)) : Promise.resolve()); };
async function openEd(n: string): Promise<Ed> {
	const page = new EventTarget();
	pages.add(page);
	const own = runPage(page, Object.assign(new EventTarget(), { visibilityState: 'visible' }));
	const handle = await openVault({ ...shared, channel: new BroadcastChannel(`w-${run}`) });
	let stalled: 'wait' | 'fail' | null = null;
	let resume = () => {};
	let resumed = Promise.resolve();
	let closed = false;
	const vault = new Proxy(handle, {
		get(t, k) {
			const v = Reflect.get(t, k);
			if (typeof v !== 'function') return v;
			if (!['write', 'read', 'list', 'deviceId'].includes(String(k))) return v.bind(t);
			return async (...args: unknown[]) => {
				if (stalled === 'fail' && k === 'write') throw new DOMException('full', 'QuotaExceededError');
				await resumed;
				if (closed) throw new Error('the tab is closed');
				return v.apply(t, args);
			};
		},
	});
	own.pinStudioVault(vault as never);
	const { store } = own;
	let source = store.loadSource(ID) ?? '';
	const shown = store.loadSource(ID) != null;
	store.saveActiveDeck(ID, 0);
	let dirty = false, on = false;
	const save = () => { if (dirty) { dirty = false; store.saveSource(ID, source, { fromShell: true }); } };
	const ed: Ed = { ...own, n, handle, close: async () => { closed = true; pages.delete(page); resume(); locks.close(page); await handle.close?.(); },
		stall(how) {
			stalled = how;
			if (how === 'wait') resumed = new Promise<void>((r) => { resume = r; });
			return () => { stalled = null; resume(); };
		}, src: () => source, save, attached: () => on,
		type(line) { const at = { '1': '## S1\n', '2': '## S2\n' }[n] ?? '# Alpha\n'; source = source.replace(at, `${at}${line}\n`); dirty = true; },
		edit(from, to) { source = source.split('\n').flatMap((l) => (l !== from ? [l] : to === null ? [] : [to])).join('\n'); dirty = true; },
		attach() { if (on) return; on = true; own.startShelf({ deckId: () => ID, owner: () => ID, source: () => source, setSource: (t) => { source = t; }, cancelAutosave: () => { dirty = false; }, flush: () => { dirty = true; save(); }, cleared: () => false, bootShown: shown, load: undefined as never }); },
	};
	eds.push(ed);
	return ed;
}
const count = (text: string, line: string) => text.split('\n').filter((l) => l === line).length;
async function freshDeck(): Promise<void> {
	mem.clear(); pages.clear(); run++; eds = []; locks = webLocks();
	shared = { blobs: memoryBlobs(), index: memoryIndex(), locks: memoryLocks() };
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: ID, title: 'Alpha', builtin: false, vault: true }]));
	const seed = await openVault({ ...shared });
	await new DeckVault({ vault: seed, slot: 9 }).save(ID, '', START);
	await seed.close?.();
	await dropCheckpoints(ID);
	const first = await openEd('0'); await first.store.decksReady(); await first.store.deckVaultSettled(); await tick(20); if (first.store.loadSource(ID) !== START) throw new Error('setup'); await first.close(); eds = [];
}
beforeEach(freshDeck);
const settle = async () => { for (let i = 0; i < 4; i++) { for (const e of eds) { e.save(); await e.store.deckVaultSettled(); } await tick(40); } };
function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** The deck a page opened after everything settled reads. */
async function reopened(): Promise<string> {
	for (const e of eds) e.attach();
	await settle();
	for (const e of eds) await e.close();
	const next = await openEd('next');
	await next.store.decksReady();
	await next.store.deckVaultSettled();
	return next.store.loadSource(ID) ?? '';
}
const once = (deck: string, lines: string[]) => expect(Object.fromEntries(lines.map((l) => [l, count(deck, l)])), deck).toEqual(Object.fromEntries(lines.map((l) => [l, 1])));

it('both type before either has read the vault: each line is there once', async () => {
	const [a, b] = [await openEd('1'), await openEd('2')];
	a.type('from A');
	b.type('from B');
	a.save();
	b.save();
	once(await reopened(), ['from A', 'from B']);
});

it("the other tab's line, heard before this editor listens, is not deleted by the next save here", async () => {
	const [a, b] = [await openEd('1'), await openEd('2')];
	await Promise.all([a.store.decksReady(), b.store.decksReady()]);
	b.type('from B');
	b.save();
	await vi.waitFor(() => expect(a.store.loadSource(ID)).toContain('from B'));
	a.type('from A');
	a.save();
	once(await reopened(), ['from A', 'from B']);
});

it.each([[2, false], [2, true], [3, false], [3, true]])('any order of typing, editing, deleting, saving and listening ends with the last text of each line (%i tabs, opened later: %s)', async (tabs, later) => {
	const wrong: string[] = [];
	const from = Number(process.env.SEED_FROM ?? 0);
	for (let seed = from + 1; seed <= from + Number(process.env.SEEDS ?? 60); seed++) {
		await freshDeck();
		const rnd = random(seed);
		// Each tab changes its own lines: two tabs changing one line is a conflict, not this test.
		const own: Record<string, string[]> = { '1': ['x'], '2': ['y'], '3': [] };
		const gone: string[] = [];
		let typed = 0;
		do await openEd(String(eds.length + 1));
		while (!later && eds.length < tabs);
		for (let step = 0; step < 14; step++) {
			if (eds.length < tabs && rnd() < 0.3) await openEd(String(eds.length + 1));
			const e = eds[Math.floor(rnd() * eds.length)];
			const mine = own[e.n];
			const roll = rnd();
			if (roll < 0.25 && typed < 4) {
				mine.push(`line ${typed++} from ${e.n}`);
				e.type(mine[mine.length - 1]);
			} else if (roll < 0.4 && mine.length) {
				const at = Math.floor(rnd() * mine.length);
				const was = mine[at];
				const to = rnd() < 0.5 ? null : `${was} again`;
				e.edit(was, to);
				gone.push(was);
				mine.splice(at, 1, ...(to === null ? [] : [to]));
			} else if (roll < 0.65) e.save();
			else if (roll < 0.8) e.attach();
			await tick(Math.floor(rnd() * 40));
		}
		const deck = await reopened();
		const bad = Object.values(own).flat().filter((l) => count(deck, l) !== 1).map((l) => `${l}: ${count(deck, l)}`);
		bad.push(...gone.filter((l) => count(deck, l)).map((l) => `${l} came back`));
		if (bad.length) wrong.push(`seed ${seed}, ${bad.join(', ')}`);
	}
	expect(wrong).toEqual([]);
}, 600_000);

/** Tab 1 with a line in the startup copy whose save has not reached the vault, and tab 2 opened on it. */
async function borrowed(how: 'wait' | 'fail' = 'wait', ready = true) {
	const one = await openEd('1');
	if (ready) await one.store.decksReady();
	const release = one.stall(how);
	one.type('from A');
	one.save();
	await tick(200); // its save is under way, and stuck
	expect(mem.get('feybon-studio-boot-src')).toContain('from A');
	const two = await openEd('2');
	expect(two.src()).toContain('from A');
	return { one, two, release };
}

it("the other tab's line, heard before this editor listens, shows once it does", async () => {
	const [a, b] = [await openEd('1'), await openEd('2')];
	await Promise.all([a.store.decksReady(), b.store.decksReady()]);
	b.type('from B');
	b.save();
	await vi.waitFor(() => expect(a.store.loadSource(ID)).toContain('from B'));
	expect(a.src()).not.toContain('from B');
	a.attach();
	expect(a.src()).toContain('from B');
});

it.each([true, false])("a tab opened on another's unsaved line does not save it again (first tab had read the vault: %s)", async (ready) => {
	// Only the other tab's landing ends the wait: the time limit never passes here.
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	try {
		const { two, release } = await borrowed('wait', ready);
		two.type('from B');
		two.save();
		await two.store.decksReady();
		await tick(200);
		release();
		once(await reopened(), ['from A', 'from B']);
	} finally {
		vi.useRealTimers();
	}
});

it('the first tab closes before its save lands: the tab opened on its line saves it', async () => {
	const { one, two } = await borrowed();
	two.type('from B');
	two.save();
	await two.store.decksReady();
	eds = [two];
	await one.close();
	once(await reopened(), ['from A', 'from B']);
});

it('one tab, cut off mid-save, then typed in at once on the next page: both lines are kept once', async () => {
	const one = await openEd('1');
	await one.store.decksReady();
	one.stall('wait');
	one.type('cut off');
	one.save();
	await one.close();
	eds = [];
	const next = await openEd('1');
	next.type('typed early');
	next.save();
	once(await reopened(), ['cut off', 'typed early']);
});

it('the first tab stays open but cannot save: the second saves its own line at once, and the first one\'s when its time is up', async () => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
	try {
		const { two } = await borrowed('fail');
		await two.store.decksReady();
		two.type('from B');
		two.save();
		const read = async () => (await new DeckVault({ vault: two.handle, slot: 7 }).readDeck(ID)) ?? '';
		await two.store.deckVaultSettled();
		expect([count(await read(), 'from A'), count(await read(), 'from B')]).toEqual([0, 1]);
		two.attach();
		expect(two.src(), 'the first line stays on screen meanwhile').toContain('from A');
		await vi.advanceTimersByTimeAsync(30_000);
		await two.store.deckVaultSettled();
		once(await read(), ['from A', 'from B']);
	} finally {
		vi.useRealTimers();
	}
});

it('the second tab closes right after its save, then the first one saves: both lines are kept', async () => {
	const { one, two, release } = await borrowed('wait', false); // before it holds the deck, as on a page still loading
	two.type('from B');
	two.save();
	await two.store.decksReady();
	eds = [one];
	release();
	await two.store.deckVaultSettled();
	await two.close();
	once(await reopened(), ['from A', 'from B']);
});

it('both tabs close, the first before its save lands: the next page has both lines', async () => {
	const { one, two } = await borrowed();
	two.type('from B');
	two.save();
	await two.store.decksReady();
	await one.close();
	await two.store.deckVaultSettled();
	await two.close();
	eds = [];
	once(await reopened(), ['from A', 'from B']);
});

it('a startup copy from an older version names no tab: its text is saved from here, as before', async () => {
	const { one, two: _, release } = await borrowed();
	release();
	await one.store.deckVaultSettled();
	for (const e of eds) await e.close();
	eds = [];
	const deck = one.src();
	const { fnv } = one.store.shelfInternals;
	mem.set('feybon-studio-boot-src', JSON.stringify({ id: ID, text: deck.replace('from A', 'from A\nolder'), base: fnv(deck) }));
	const next = await openEd('2');
	next.type('typed early');
	next.save();
	once(await reopened(), ['from A', 'older', 'typed early']);
});

it('no storage for decks: the text typed over the startup copy stays in it', async () => {
	const { one } = await borrowed();
	await one.close();
	eds = [];
	const text = JSON.parse(mem.get('feybon-studio-boot-src') ?? '{}').text;
	const next = await openEd('2');
	next.stall('fail');
	next.type('from B');
	next.save();
	await next.store.decksReady();
	await next.store.deckVaultSettled();
	await next.close();
	eds = [];
	expect(text).toContain('from A');
	once(await reopened(), ['from A', 'from B']);
});

/** A save by a third tab. */
async function thirdTabSaves(line: string): Promise<void> {
	const vault = await openVault({ ...shared, channel: new BroadcastChannel(`w-${run}`) });
	await new DeckVault({ vault, slot: 8 }).save(ID, START, START.replace('# Alpha\n', `# Alpha\n${line}\n`));
}

it("a third tab's save is not taken for the first tab's: the first one's line stays on screen, and is saved when it closes", async () => {
	const { one, two } = await borrowed('fail');
	two.attach();
	await two.store.decksReady();
	two.type('from B');
	two.save();
	await two.store.deckVaultSettled();
	await thirdTabSaves('from C');
	await tick(200);
	expect(two.src()).toContain('from A');
	eds = [two];
	await one.close();
	once(await reopened(), ['from A', 'from B', 'from C']);
});

it.each([[null, 0], ['from A, and more', 1]])("the second tab changes the first one's line to %s before it is saved: the change stands", async (to, times) => {
	const { two, release } = await borrowed('wait', false);
	await two.store.decksReady();
	two.edit('from A', to);
	two.save();
	await two.store.deckVaultSettled();
	release();
	const deck = await reopened();
	expect([count(deck, 'from A'), to ? count(deck, to) : 0], deck).toEqual([0, times]);
});

it('the deck is deleted in another tab while the second waits: it does not come back', async () => {
	const { one, two } = await borrowed('fail');
	await two.store.decksReady();
	two.type('from B');
	two.save();
	await two.store.deckVaultSettled();
	const vault = await openVault({ ...shared, channel: new BroadcastChannel(`w-${run}`) });
	const other = new DeckVault({ vault, slot: 8 });
	await other.remove(ID);
	await tick(200);
	await one.close();
	await two.store.deckVaultSettled();
	await tick(200);
	expect(await other.readDeck(ID)).toBeNull();
	expect(two.store.loadSource(ID)).toBeNull();
});

it('a deck heard changed before the editor listens, left and opened again: the change is not added twice', async () => {
	const [a, b] = [await openEd('1'), await openEd('2')];
	await Promise.all([a.store.decksReady(), b.store.decksReady()]);
	b.type('from B');
	b.save();
	await vi.waitFor(() => expect(a.store.loadSource(ID)).toContain('from B'));
	a.store.saveActiveDeck('deck-b', 0);
	a.store.saveActiveDeck(ID, 0);
	const text = a.store.loadSource(ID) ?? '';
	a.store.saveSource(ID, text.replace('## S1\n', '## S1\nfrom A\n'), { fromShell: true });
	await a.store.deckVaultSettled();
	once((await new DeckVault({ vault: a.handle, slot: 7 }).readDeck(ID)) ?? '', ['from A', 'from B']);
});

it('one tab, typed early while storage is full, then with room again: each line is saved once', async () => {
	const one = await openEd('1');
	const room = one.stall('fail');
	one.type('early');
	one.save();
	await one.store.decksReady();
	await one.store.deckVaultSettled();
	room();
	one.type('later');
	one.save();
	once(await reopened(), ['early', 'later']);
});
