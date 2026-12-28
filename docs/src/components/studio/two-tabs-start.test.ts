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
	const contents = `export * as store from './studio-store'; export * as versions from './checkpoint-store'; export { pinStudioVault } from './media-vault'; export { startShelf } from './deck-shelf-shell'; export { moveDecksIntoVault, settleDeckStorage } from './deck-vault-move';`;
	const out = await build({ stdin: { contents, resolveDir: HERE, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'tab', platform: 'browser', tsconfig: path.join(HERE, '../../../tsconfig.json'), jsx: 'automatic', logLevel: 'error', define: { 'import.meta.env': '{}', 'globalThis.navigator': 'navigator' }, loader: { '.md': 'text', '.css': 'text' } });
	code = `${out.outputFiles[0].text}\nreturn tab;`;
});
type Page = { store: typeof import('./studio-store'); versions: typeof import('./checkpoint-store'); pinStudioVault: typeof import('./media-vault').pinStudioVault; startShelf: typeof import('./deck-shelf-shell').startShelf; moveDecksIntoVault: typeof import('./deck-vault-move').moveDecksIntoVault; settleDeckStorage: typeof import('./deck-vault-move').settleDeckStorage };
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
	const shown = store.loadSource(ID) != null;
	let source = shown ? store.deckSourceFor({ id: ID } as never) : '';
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
/** The deck as a new one is in its first seconds: in its localStorage key, which every tab writes, until a tab moves it. */
async function freshKeyDeck(): Promise<void> {
	await freshDeck();
	const seed = new DeckVault({ vault: await openVault({ ...shared }), slot: 9 });
	await seed.remove(ID, { trash: false });
	mem.clear();
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: ID, title: 'Alpha', builtin: false }]));
	mem.set(`feybon-studio-src-${ID}`, JSON.stringify(START));
	mem.set('feybon-deck-move-backed-up', '1');
}
beforeEach(freshDeck);
const settle = async () => { for (let i = 0; i < 4; i++) { for (const e of eds) { e.save(); await e.store.deckVaultSettled(); } await tick(40); } };
function random(seed: number) { let s = seed; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** The deck a page opened after everything settled reads. */
async function reopened(): Promise<string> {
	for (const e of eds) e.attach();
	for (const e of eds) await e.store.decksReady();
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

/** A tab that has heard another's line, with no editor listening yet. */
async function heardFromB(): Promise<Ed> {
	const [a, b] = [await openEd('1'), await openEd('2')];
	await Promise.all([a.store.decksReady(), b.store.decksReady()]);
	b.type('from B');
	b.save();
	await vi.waitFor(() => expect(a.store.loadSource(ID)).toContain('from B'));
	return a;
}
it.each([true, false])('a deck still in its localStorage key, typed in from two tabs, then moved: each line is there once (editors listen: %s)', async (listen) => {
	await freshKeyDeck();
	const [a, b] = [await openEd('1'), await openEd('2')];
	if (listen) for (const e of [a, b]) e.attach();
	a.type('from A');
	a.save();
	b.type('from B');
	b.save();
	a.type('more from A');
	a.save();
	await a.moveDecksIntoVault();
	once(await reopened(), ['from A', 'from B', 'more from A']);
});
it("the other tab's line, heard before this editor listens, is not deleted by the next save here", async () => {
	const a = await heardFromB();
	a.type('from A');
	a.save();
	once(await reopened(), ['from A', 'from B']);
});

// 'later': a tab opens once what the others saved has landed. 'mid-save' does not wait: a tab that opens on another's unsaved
// text can still save it a second time (#4618, what remains), so that one checks only that nothing is lost.
it.each([
	[2, 'together'],
	[3, 'together'],
	[2, 'later'],
	[3, 'later'],
	[2, 'on a deck in its key'],
	[3, 'on a deck in its key'],
	[2, 'mid-save'],
	[3, 'mid-save'],
] as const)('any order of typing, editing, deleting, saving and listening ends with the last text of each line (%i tabs, opened %s)', async (tabs, opened) => {
	const wrong: string[] = [];
	const from = Number(process.env.SEED_FROM ?? 0);
	for (let seed = from + 1; seed <= from + Number(process.env.SEEDS ?? 60); seed++) {
		const inKey = opened === 'on a deck in its key';
		await (inKey ? freshKeyDeck() : freshDeck());
		const rnd = random(seed);
		// Each tab changes its own lines: two tabs changing one line is a conflict, not this test.
		const own: Record<string, string[]> = { '1': ['x'], '2': ['y'], '3': [] };
		const gone: string[] = [];
		let typed = 0;
		do await openEd(String(eds.length + 1));
		while ((inKey || opened === 'together') && eds.length < tabs);
		for (let step = 0; step < 14; step++) {
			if (eds.length < tabs && rnd() < 0.3) {
				if (opened === 'later') for (const e of eds) await e.store.deckVaultSettled();
				await openEd(String(eds.length + 1));
			}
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
			else if (roll < 0.9 && inKey) void e.moveDecksIntoVault();
			await tick(Math.floor(rnd() * 40));
		}
		if (inKey) await eds[0].moveDecksIntoVault();
		const deck = await reopened();
		const bad = Object.values(own).flat().filter((l) => (opened === 'mid-save' ? !count(deck, l) : count(deck, l) !== 1)).map((l) => `${l}: ${count(deck, l)}`);
		if (opened !== 'mid-save') bad.push(...gone.filter((l) => count(deck, l)).map((l) => `${l} came back`));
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
	const a = await heardFromB();
	expect(a.src()).not.toContain('from B');
	a.attach();
	expect(a.src()).toContain('from B');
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

it("a third tab saves while the first cannot: the first one's line stays on the second's screen, and all three are saved", async () => {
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

// As the shell does it: each way ends with `deckSourceFor` giving the editor its text.
it.each([
	['another deck, then this one', (s: Ed['store']) => { s.saveActiveDeck('deck-b', 0); s.saveActiveDeck(ID, 0); }],
	['this deck picked again', () => {}],
	['deleted, then Undo', (s: Ed['store']) => { s.stageDeckDelete(ID); s.saveActiveDeck('deck-b', 0); s.restoreDeckDelete(ID); s.saveActiveDeck(ID, 0); }],
])('a deck heard changed before the editor listens, then loaded again (%s): the change is not added twice', async (_how, leave) => {
	const a = await heardFromB();
	leave(a.store);
	await a.store.deckVaultSettled();
	const text = a.store.deckSourceFor({ id: ID } as never);
	a.store.saveSource(ID, text.replace('## S1\n', '## S1\nfrom A\n'), { fromShell: true });
	await a.store.deckVaultSettled();
	once((await new DeckVault({ vault: a.handle, slot: 7 }).readDeck(ID)) ?? '', ['from A', 'from B']);
});

it.each([true, false])('a line typed on full storage, then the deck deleted here and on another device, then Undo: the line is saved (typed before the vault was read: %s)', async (early) => {
	const one = await openEd('1');
	if (!early) await one.store.decksReady();
	const room = one.stall('fail');
	one.type('early');
	one.save();
	await one.store.decksReady();
	await one.store.deckVaultSettled();
	room();
	one.store.stageDeckDelete(ID);
	const other = await openEd('2');
	await other.store.decksReady();
	other.store.deleteDeck(ID);
	await other.store.deckVaultSettled();
	await tick(200);
	one.store.restoreDeckDelete(ID);
	await tick(200);
	await one.store.deckVaultSettled();
	one.type('later');
	one.save();
	await one.store.deckVaultSettled();
	once((await new DeckVault({ vault: one.handle, slot: 7 }).readDeck(ID)) ?? '', ['early', 'later']);
});

it.each([true, false])('a deck in its key, another tab saves without this one\'s line: the line stays on screen and is in the deck (editor listens: %s)', async (listen) => {
	await freshKeyDeck();
	const [a, b] = [await openEd('1'), await openEd('2')];
	if (listen) a.attach();
	a.type('from A');
	a.save();
	// B has not heard of A's save, or is a tab of an older version: it writes its own whole text.
	b.type('from B');
	b.save();
	a.type('more from A');
	a.save();
	expect(a.src()).toContain('from A');
	b.type('more from B');
	b.save();
	await b.moveDecksIntoVault();
	once(await reopened(), ['from A', 'more from A', 'from B', 'more from B']);
});

it('a tab opened on what another had saved to the key: neither one\'s lines are doubled', async () => {
	await freshKeyDeck();
	const a = await openEd('1');
	a.type('from A');
	a.save();
	const b = await openEd('2');
	a.type('more from A');
	a.save();
	b.type('from B');
	b.save();
	await a.moveDecksIntoVault();
	once(await reopened(), ['from A', 'more from A', 'from B']);
});

const kept = (e: Ed) => [...e.store.shelfInternals.keyTexts.values()].flat();
const typeOn = (e: Ed, n: number) => { for (let i = 0; i < n; i++) { e.type(`line ${i}`); e.save(); } };

it('the texts a tab remembers for a deck in its key: at most 40, the first of them the one it opened, and only 3 of a very large deck', async () => {
	await freshKeyDeck();
	const a = await openEd('1');
	typeOn(a, 60);
	expect([kept(a).length, kept(a)[0], kept(a)[39]]).toEqual([40, START, a.src()]);
	a.type('x'.repeat(2_000_000));
	a.save();
	typeOn(a, 5);
	expect([kept(a).length, kept(a)[0], kept(a)[2]]).toEqual([3, START, a.src()]);
});

it('they are let go once the deck is in the vault, moved by this tab or by another', async () => {
	await freshKeyDeck();
	const [a, b] = [await openEd('1'), await openEd('2')];
	for (const e of [a, b]) { e.attach(); typeOn(e, 3); expect(kept(e)).not.toEqual([]); }
	await b.moveDecksIntoVault();
	await settle();
	expect([kept(a), kept(b)]).toEqual([[], []]);
});

it('they are let go when another deck is typed in, and when a deck that is not open moves', async () => {
	await freshKeyDeck();
	const a = await openEd('1');
	typeOn(a, 3);
	mem.set('feybon-studio-src-other', JSON.stringify(START));
	a.store.deckSourceFor({ id: 'other' } as never);
	a.store.saveSource('other', `${START}more`, { fromShell: true });
	expect([...a.store.shelfInternals.keyTexts.keys()]).toEqual(['other']);
	typeOn(a, 1);
	a.store.saveActiveDeck('other', 0);
	await a.moveDecksIntoVault();
	expect(kept(a)).toEqual([]);
});

it.each(['has no vault', 'cannot move its decks', 'keeps its decks in localStorage'])('a browser that %s remembers none once that is known', async (why) => {
	await freshKeyDeck();
	const a = await openEd('1');
	typeOn(a, 3);
	if (why === 'has no vault') a.pinStudioVault(null);
	if (why === 'cannot move its decks') mem.set('feybon-deck-move-attempt', '3');
	if (why === 'keeps its decks in localStorage') mem.set('feybon-deck-storage', 'local');
	await a.settleDeckStorage();
	expect(kept(a)).toEqual([]);
	typeOn(a, 3);
	expect(kept(a)).toEqual([]);
	expect(JSON.parse(mem.get(`feybon-studio-src-${ID}`) ?? '')).toBe(a.src());
});

it('one tab, a deck in its key: each save writes the text it was given, byte for byte', async () => {
	await freshKeyDeck();
	const { store } = await openEd('1');
	for (const text of [`${START}typed\r\n`, `${START}typed\r\nmore\n`, START.replace('x', 'typed')]) {
		store.saveSource(ID, text, { fromShell: true });
		expect(mem.get(`feybon-studio-src-${ID}`)).toBe(JSON.stringify(text));
	}
});

it('storage blocked by the browser after the deck opened: a save reports it and does not throw', async () => {
	await freshKeyDeck();
	const { store } = await openEd('1');
	const errors: unknown[] = [];
	store.onSourceWriteError(({ error }) => errors.push(error));
	const blocked = () => { throw new DOMException('blocked', 'SecurityError'); };
	const spies = [vi.spyOn(localStorage, 'getItem').mockImplementation(blocked), vi.spyOn(localStorage, 'setItem').mockImplementation(blocked)];
	expect(store.saveSource(ID, `${START}typed\n`, { fromShell: true })).toBe(false);
	for (const spy of spies) spy.mockRestore();
	expect(errors).toHaveLength(1);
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
