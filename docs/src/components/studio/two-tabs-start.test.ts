// @vitest-environment node
// Two tabs opened on one saved deck, typed in before each has read the vault or before its editor listens for the other
// (#4618). Each tab runs its own copy of the store and the shell's own listener (deck-shelf-shell `startShelf`) over one
// storage, one vault and one set of Web Locks, as two browser tabs do. Its editor keeps its own text.

import { createHash } from 'node:crypto';
import { random } from '@/test/seeded';
import 'fake-indexeddb/auto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { memoryBlobs, memoryIndex, memoryLocks, openVault, type VaultHandle } from '@/lib/vault';
import { installMemoryStorage } from '@/test/memory-storage';
import { dropCheckpoints } from './checkpoint-store';
import { DeckVault } from './deck-vault';
import { sumOf } from './typed-early';

const mem = installMemoryStorage();
// Hashed in the same turn: the thread pool's answer comes at no fixed turn, and `tick` below counts turns.
const { randomUUID, getRandomValues } = { randomUUID: crypto.randomUUID.bind(crypto), getRandomValues: crypto.getRandomValues.bind(crypto) };
vi.stubGlobal('crypto', { randomUUID, getRandomValues, subtle: { digest: async (_: string, b: Uint8Array) => new Uint8Array(createHash('sha256').update(b).digest()).buffer } });
const ID = 'deck-a';
const START = '# Alpha\n\n## S1\n\nx\n\n## S2\n\ny\n';

/** Web Locks shared by every tab: exclusive, in order, freed when the work ends or the tab that asked closes. */
function webLocks() {
	/** What a tab waits for once it has a lock: the system stopped it there. */
	let gate: ((tab: object, name: string) => Promise<void> | undefined) | null = null;
	type Ask = { name: string; tab: object; run: () => void };
	const held = new Map<string, Ask>();
	let line: Ask[] = [];
	/** Closed tabs: what still runs of one here asks for no lock again. */
	const shut = new WeakSet<object>();
	const next = (name: string) => {
		held.delete(name);
		const ask = line.find((a) => a.name === name);
		if (!ask) return;
		line = line.filter((a) => a !== ask);
		ask.run();
	};
	const forTab = (tab: object) => ({
		request(name: string, a: unknown, b?: unknown): Promise<unknown> {
			if (shut.has(tab)) return new Promise(() => {});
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
						Promise.resolve(gate?.(tab, name))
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
		shut.add(tab);
		line = line.filter((a) => a.tab !== tab);
		for (const [name, a] of [...held]) if (a.tab === tab) next(name);
	};
	return { forTab, close, stopAt: (g: typeof gate) => { gate = g; } };
}

const HERE = import.meta.dirname;
/** How many turns an `import()` of the vault half takes, each time: the site's loader needs some even for a loaded module
 *  (50 ms in a trace, #4618), and a bundle for a test needs none. */
let importTurns = () => 0;
/** The store as one script a page runs: of this version, and of an older one for the long run (below). */
const codes = { now: '', before: '' };
let version: keyof typeof codes = 'now';
async function bundle(dir: string): Promise<string> {
	const contents = `export * as store from './studio-store'; export * as versions from './checkpoint-store'; export { pinStudioVault } from './media-vault'; export { moveDecksIntoVault } from './deck-vault-move'; export { startShelf } from './deck-shelf-shell';`;
	const out = await build({ stdin: { contents, resolveDir: dir, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: 'tab', platform: 'browser', tsconfig: path.join(dir, '../../../tsconfig.json'), jsx: 'automatic', logLevel: 'error', define: { 'import.meta.env': '{}', 'globalThis.navigator': 'navigator' }, loader: { '.md': 'text', '.css': 'text' }, plugins: [{
		name: 'as-on-the-site',
		setup(b) {
			const change = (file: RegExp, from: string, to: string) => b.onLoad({ filter: file }, async ({ path: at }) => {
				const text = await readFile(at, 'utf8');
				expect(text.split(from), at).toHaveLength(2);
				return { contents: text.replace(from, to), loader: 'ts' };
			});
			change(/studio-store\.ts$/, "import('./deck-shelf-io').then(", "late().then(() => import('./deck-shelf-io')).then(");
		},
	}] });
	return `${out.outputFiles[0].text}\nreturn tab;`;
}
beforeAll(async () => {
	codes.now = await bundle(HERE);
	if (process.env.OLD_DOCS) codes.before = await bundle(path.join(process.env.OLD_DOCS, 'src/components/studio'));
}, 60_000);
type Page = { moveDecksIntoVault: typeof import('./deck-vault-move').moveDecksIntoVault; store: typeof import('./studio-store'); versions: typeof import('./checkpoint-store'); pinStudioVault: typeof import('./media-vault').pinStudioVault; startShelf: typeof import('./deck-shelf-shell').startShelf };
/** One tab's own `sessionStorage`: the store keeps this tab's startup copy there. */
function tabStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
	const own = new Map<string, string>();
	return { getItem: (k) => own.get(k) ?? null, setItem: (k, v) => void own.set(k, String(v)), removeItem: (k) => void own.delete(k) };
}
const pages = new Set<EventTarget>();
/** Stopped by the system: no event reaches them. */
const deaf = new Set<EventTarget>();
/** `localStorage`, which tells every other page of a change, a task later, as a browser does. */
function storageOf(page: EventTarget): Storage {
	const tell = (key: string, oldValue: string | null, newValue: string | null) => {
		if (oldValue === newValue) return;
		for (const other of pages) if (other !== page) setImmediate(() => pages.has(other) && !deaf.has(other) && other.dispatchEvent(Object.assign(new Event('storage'), { key, oldValue, newValue })));
	};
	const over: Partial<Storage> = {
		setItem(key, value) {
			if (!pages.has(page)) return; // a closed tab runs no more
			const was = mem.get(key) ?? null;
			const more = String(value).length - (was?.length ?? -key.length);
			if (more > room) throw new DOMException('full', 'QuotaExceededError');
			room -= more;
			localStorage.setItem(key, value);
			tell(key, was, String(value));
		},
		removeItem(key) {
			if (!pages.has(page)) return;
			const was = mem.get(key) ?? null;
			if (was !== null) room += key.length + was.length;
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
		late: () => tick(importTurns()),
	};
	return new Function(...Object.keys(own), codes[version])(...Object.values(own)) as Page;
}


type Stall = 'wait' | 'fail' | RegExp;
type Ed = Page & { n: string; tab: object; /** Opens another deck here. */ go: (id: string) => string; put: (text: string) => void; src: () => string; type: (line: string) => void; edit: (from: string, to: string | null) => void; save: () => void; attach: () => void; attached: () => boolean; handle: VaultHandle; close: () => Promise<void>; /** Its vault work waits until the returned call, or its writes fail until then, or only writes of files that match wait. */ stall: (how: Stall) => () => void; /** Hidden, it hears nothing from other tabs, as on iOS, until the returned call shows it again. */ hide: () => () => void };
let locks: ReturnType<typeof webLocks>;
let shared: { blobs: ReturnType<typeof memoryBlobs>; index: ReturnType<typeof memoryIndex>; locks: ReturnType<typeof memoryLocks> };
let eds: Ed[]; let run = 0;
const tick = async (n: number) => { for (let i = 0; i < n; i++) await (i % 4 === 3 ? new Promise((r) => setImmediate(r)) : Promise.resolve()); };
/** A second deck, which a starting tab reads after the first, and what that read waits for. */
const LATER = 'deck-b';
let laterRead = (_tab: string): Promise<unknown> => Promise.resolve();
let failRead: RegExp | null = null;
/** How many letters localStorage has left. */
let room = Number.POSITIVE_INFINITY;
async function laterDeck(): Promise<void> {
	const seed = await openVault({ ...shared });
	await new DeckVault({ vault: seed, slot: 9 }).save(LATER, '', '# Beta\n');
	await seed.close?.();
}
/** Saves that failed on a fault of ours: a full store or a closed tab says so in another way. */
const faults: string[] = [];
/** `edits`: the deck its editor has. */
async function openEd(n: string, deck = ID, edits = ID): Promise<Ed> {
	const page = new EventTarget();
	pages.add(page);
	const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
	const own = runPage(page, doc);
	const handle = await openVault({ ...shared, channel: new BroadcastChannel(`w-${run}`) });
	let stalled: Stall | null = null;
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
				if (!(stalled instanceof RegExp) || (k === 'write' && stalled.test(String(args[0])))) await resumed;
				if (k === 'read' && args[0] === `Decks/${LATER}.md`) await laterRead(n);
				if (k === 'read' && failRead?.test(String(args[0]))) throw new DOMException('the file could not be read', 'NotReadableError');
				if (closed) throw new Error('the tab is closed');
				return v.apply(t, args);
			};
		},
	});
	own.pinStudioVault(vault as never);
	const { store } = own;
	store.onSourceWriteError(({ error }) => { if (/^(Type|Reference|Range)Error/.test(String(error))) faults.push(`tab ${n}: ${String(error)}`); });
	let source = deck === edits ? (store.sourceToOpen ?? store.deckSourceFor)({ id: deck, slides: [] } as never) : '';
	// As the page does: the first render names the open deck, so the later save of the slide writes no cache of its own.
	store.loadBootDeck();
	store.saveActiveDeck(deck, 0);
	let dirty = false, on = false;
	const save = () => { if (dirty) { dirty = false; store.saveSource(edits, source, { fromShell: true }); } };
	const ed: Ed = { ...own, n, tab: page, handle, go(id) { edits = id; store.saveActiveDeck(id, 0); source = (store.sourceToOpen ?? store.deckSourceFor)({ id, slides: [] } as never); return id; }, close: async () => { closed = true; pages.delete(page); resume(); locks.close(page); await handle.close?.(); },
		stall(how) {
			stalled = how;
			if (how !== 'fail') resumed = new Promise<void>((r) => { resume = r; });
			return () => { stalled = null; resume(); };
		},
		hide() {
			doc.visibilityState = 'hidden';
			doc.dispatchEvent(new Event('visibilitychange'));
			deaf.add(page);
			return () => {
				deaf.delete(page);
				doc.visibilityState = 'visible';
				doc.dispatchEvent(new Event('visibilitychange'));
			};
		}, src: () => source, put(text) { source = text; dirty = true; }, save, attached: () => on,
		type(line) { const at = { '1': '## S1\n', '2': '## S2\n' }[n] ?? '# Alpha\n'; source = source.replace(at, `${at}${line}\n`); dirty = true; },
		edit(from, to) { source = source.split('\n').flatMap((l) => (l !== from ? [l] : to === null ? [] : [to])).join('\n'); dirty = true; },
		attach() { if (on) return; on = true; own.startShelf({ deckId: () => edits, source: () => source, setSource: (t) => { source = t; }, cancelAutosave: () => { dirty = false; }, flush: () => { dirty = true; save(); }, cleared: () => false, openAwaited: (id) => { if (store.textAwaited(id) && store.deckLoaded(id)) { source = store.deckSourceFor({ id, slides: [] } as never); dirty = false; } } }); },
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
beforeEach(() => { failRead = null; room = Number.POSITIVE_INFINITY; importTurns = () => 0; laterRead = () => Promise.resolve(); return freshDeck(); });
afterEach(() => expect(faults.splice(0)).toEqual([]));
/** Until no tab has a save under way: one tab's landing reaches the others as a message, and hearing it can make them save. */
const settle = async (save = true) => { for (let i = 0; i < 4; i++) { for (const e of eds) { if (save) e.save(); await e.store.deckVaultSettled(); } await tick(40); } };
/** How long a signal may take on a busy machine. */
const WAIT = { timeout: 15_000 };
/** The seeds a test runs: `n` of them, or SEEDS, after SEED_FROM. */
const seeds = (n: number, found: number[] = []) => [...(process.env.SEEDS ? [] : found), ...Array.from({ length: Number(process.env.SEEDS ?? n) }, (_, i) => Number(process.env.SEED_FROM ?? 0) + 1 + i)];
/** Orders that once went wrong. */
const FOUND = { letters: [60942, 63429], tabs: [9100282, 9102928], pages: [50440, 100536, 150342, 303218], within: [557, 852] };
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
	await vi.waitFor(() => expect(a.store.loadSource(ID)).toContain('from B'), WAIT);
	return a;
}
it('a tab opened before the other saved, and reading the vault after: it does not save its older text over the line', async () => {
	const [a, b] = [await openEd('1'), await openEd('2')];
	await a.store.decksReady();
	a.type('from A');
	a.save();
	await a.store.deckVaultSettled();
	b.attach();
	await b.store.decksReady();
	await b.store.deckVaultSettled();
	expect(b.src()).toContain('from A');
	once(await reopened(), ['from A']);
});

it("the other tab's line, heard before this editor listens, is not deleted by the next save here", async () => {
	const a = await heardFromB();
	a.type('from A');
	a.save();
	once(await reopened(), ['from A', 'from B']);
});

// 'later': a tab opens once what the others saved has landed. 'mid-save' does not wait: a tab opens on another's unsaved text.
it.each([
	[2, 'together'],
	[3, 'together'],
	[2, 'later'],
	[3, 'later'],
	[2, 'mid-save'],
	[3, 'mid-save'],
	[2, 'mid-save, to read only'],
	[3, 'mid-save, to read only'],
] as const)('any order of typing, editing, deleting, saving and listening ends with the last text of each line (%i tabs, opened %s)', async (tabs, opened) => {
	const wrong: string[] = [];
	for (const seed of seeds(20)) {
		await freshDeck();
		const rnd = random(seed);
		const turns = random(seed + 0.5); // its own numbers, so a seed's steps stay the same
		importTurns = () => Math.floor(turns() * 60);
		// A starting tab reads its decks one after another, and the others go on saving in between.
		await laterDeck();
		const reading = opened === 'mid-save, to read only';
		laterRead = async () => {
			await tick(Math.floor(turns() * 60));
		};
		// Each tab changes its own lines, and deletes the others': two tabs changing one line at once is a conflict, not this test.
		const own: Record<string, string[]> = { '1': ['x'], '2': ['y'], '3': [] };
		const gone: string[] = [];
		let typed = 0;
		do await openEd(String(eds.length + 1));
		while (opened === 'together' && eds.length < tabs);
		for (let step = 0; step < 14; step++) {
			if (eds.length < tabs && rnd() < 0.3) {
				if (opened === 'later') await settle(false);
				await openEd(String(eds.length + 1));
			}
			const any = eds[Math.floor(rnd() * eds.length)];
			const roll = rnd();
			const e = reading && (roll < 0.65 || roll >= 0.8) ? eds[0] : any; // the others only listen
			const mine = own[e.n];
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
			else if (roll < 0.9) {
				// Another tab's line, as it is now and shown here.
				const theirs = Object.values(own).filter((l) => l !== mine).flatMap((l) => l.filter((t) => count(e.src(), t)).map((t) => [l, t] as const));
				const [lines, was] = theirs[Math.floor(rnd() * theirs.length)] ?? [];
				if (lines && was) {
					e.edit(was, null);
					gone.push(was);
					lines.splice(lines.indexOf(was), 1);
				}
			}
			await tick(Math.floor(rnd() * 40));
		}
		const deck = await reopened();
		const bad = Object.values(own).flat().filter((l) => count(deck, l) !== 1).map((l) => `${l}: ${count(deck, l)}`);
		bad.push(...gone.filter((l) => count(deck, l)).map((l) => `${l} came back`));
		if (bad.length) wrong.push(`seed ${seed}, ${bad.join(', ')}`);
	}
	expect(wrong).toEqual([]);
}, 600_000);

/** The deck as a new one is until the vault has been read: in its localStorage key, with nothing in the vault. */
async function inItsKey(text = START): Promise<void> {
	await freshDeck();
	const v = await openVault({ ...shared });
	for (const e of await v.list('', { recursive: true })) await v.remove(e.path);
	await v.close?.();
	mem.clear();
	mem.set('feybon-studio-deck-index', JSON.stringify([{ id: ID, title: 'Alpha', builtin: false }]));
	mem.set(`feybon-studio-src-${ID}`, JSON.stringify(text));
}
it('a deck still in its key, typed in and moved by one tab: the idle tab beside it shows the line', async () => {
	await inItsKey();
	const [a, b] = [await openEd('1'), await openEd('2')];
	b.attach();
	await b.store.decksReady();
	await tick(40);
	a.type('from A');
	a.save();
	const write = a.stall(/^Decks\//);
	const moved = a.moveDecksIntoVault({ pack: async () => new Blob(['z']) });
	await tick(400);
	write();
	const release = a.stall('wait'); // the file is written now, and the key is still there
	const file = new DeckVault({ vault: b.handle, slot: 8 });
	while ((await file.readDeck(ID)) === null) await tick(1);
	await tick(400);
	expect(mem.has(`feybon-studio-src-${ID}`)).toBe(true);
	release();
	await moved;
	await settle(false);
	expect(b.src()).toContain('from A');
});
it('a deck still in its key, any order of typing, editing, saving, listening and moving it to the vault: each tab’s lines are there once, and every tab shows them', async () => {
	const wrong: string[] = [];
	for (const seed of seeds(40)) {
		await inItsKey();
		const rnd = random(seed);
		const turns = random(seed + 0.5);
		importTurns = () => Math.floor(turns() * 60);
		const own: Record<string, string[]> = { '1': ['x'], '2': ['y'] };
		const moves: Promise<unknown>[] = [];
		const move = (e: Ed) => void moves.push(e.moveDecksIntoVault({ pack: async () => new Blob(['z']) }));
		await openEd('1');
		if (rnd() < 0.5) await openEd('2');
		for (let step = 0; step < 16; step++) {
			if (eds.length < 2 && rnd() < 0.3) await openEd('2');
			const e = eds[Math.floor(rnd() * eds.length)];
			const mine = own[e.n];
			const roll = rnd();
			if (roll < 0.3) {
				mine.push(`line ${step} from ${e.n}`);
				e.type(mine[mine.length - 1]);
			} else if (roll < 0.4 && mine.length) {
				const at = Math.floor(rnd() * mine.length);
				const to = rnd() < 0.5 ? null : `${mine[at]} again`;
				e.edit(mine[at], to);
				mine.splice(at, 1, ...(to === null ? [] : [to]));
			} else if (roll < 0.7) e.save();
			else if (roll < 0.85) e.attach();
			else move(e);
			await tick(Math.floor(rnd() * 40));
		}
		for (const e of eds) {
			e.save();
			move(e);
		}
		await Promise.all(moves);
		const tabs = [...eds];
		const deck = await reopened();
		const bad = Object.entries(own).flatMap(([n, l]) => l.filter((x) => count(deck, x) !== 1).map((x) => `${n} ${x}: ${count(deck, x)}`));
		bad.push(...deck.split('\n').filter((l) => /^(x|y|line )/.test(l) && !Object.values(own).flat().includes(l)).map((l) => `${l} came back`));
		if (mem.has(`feybon-studio-src-${ID}`)) bad.push('still in its key');
		for (const e of tabs) if (e.src() !== deck) bad.push(`tab ${e.n} shows another text`);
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

// The tab reads the decks one after another, so what it read of this one can be old by the time it decides (the review of #4641).
it.each([
	['a second line', (a: Ed) => a.type('second'), ['from A', 'second']],
	['the same line made longer', (a: Ed) => a.edit('from A', 'from A and more'), ['from A and more']],
	['a change elsewhere', (a: Ed) => a.edit('x', 'x2'), ['from A', 'x2']],
] as const)('a tab opened mid-save, still reading the other decks as that save and %s land: nothing doubles', async (_, change, lines) => {
	await laterDeck();
	const { one, two, release } = await borrowed();
	let read = () => {};
	const waits = new Promise<void>((r) => { read = r; });
	laterRead = () => waits;
	two.attach();
	await tick(200); // it has read this deck, and waits on the next
	release();
	await one.store.deckVaultSettled();
	change(one);
	one.save();
	await one.store.deckVaultSettled();
	read();
	const deck = await reopened();
	expect(deck.split('\n').filter((l) => /from A|second|x/.test(l)).sort()).toEqual([...lines, ...(lines.includes('x2' as never) ? [] : ['x'])].sort());
});

it('a save made just as the vault half finishes loading keeps its place', async () => {
	for (const turns of [0, 1])
		for (let after = 0; after < 12; after++) {
			await freshDeck();
			importTurns = () => turns;
			const one = await openEd('1');
			one.type('first');
			one.save();
			for (let i = 0; i < after; i++) await Promise.resolve();
			one.type('second');
			one.save();
			once(await reopened(), ['first', 'second']);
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

it.each([
	['before the stamp', /head\.json$/],
	['between the stamp and deck.md', /^Decks\/[^/]+\.md$/],
])('one tab, cut off once its edit is in the doc files but %s, then typed in at once on the next page: both lines are kept once', async (_, file) => {
	const one = await openEd('1');
	await one.store.decksReady();
	one.stall(file);
	one.type('cut off');
	one.save();
	await expect.poll(async () => (await new DeckVault({ vault: one.handle, slot: 7 }).fullText(ID))?.includes('cut off')).toBe(true);
	await one.close();
	eds = [];
	const next = await openEd('1');
	expect(next.src()).toContain('cut off');
	next.type('typed early');
	next.save();
	once(await reopened(), ['cut off', 'typed early']);
});

it('one tab, a save that failed on full storage, then another deck and a reload: the edit is saved by the next page', async () => {
	await laterDeck();
	const one = await openEd('1');
	await one.store.decksReady();
	one.stall('fail');
	one.type('no room');
	one.save();
	await one.store.deckVaultSettled();
	one.store.saveActiveDeck(LATER, 0);
	await one.store.deckVaultSettled();
	await one.close();
	eds = [];
	once(await reopened(), ['no room']);
});

it.each([false, true])('a page that starts from an older copy than the vault, then is cut off mid-save: its line is saved by the next page (typed in at once there: %s)', async (early) => {
	const older = mem.get('feybon-studio-boot-src') as string;
	const two = await openEd('2');
	await two.store.decksReady();
	two.type('from B');
	two.save();
	await two.store.deckVaultSettled();
	await two.close();
	mem.set('feybon-studio-boot-src', older);
	eds = [];
	const one = await openEd('1');
	await one.store.decksReady();
	one.attach();
	await vi.waitFor(() => expect(one.src()).toContain('from B'), WAIT);
	one.stall('wait');
	one.type('cut off');
	one.save();
	await one.close();
	eds = [];
	const next = await openEd('1');
	if (early) {
		next.type('typed early');
		next.save();
	}
	once(await reopened(), ['cut off', 'from B', ...(early ? ['typed early'] : [])]);
});

// The opening tab reads the closed tab's line while the older tab's save is still going (#4728).
it('three tabs: one closes as its line reaches the files, an older one saves, one opens: each line is there once (#4728)', async () => {
	const [older, closing] = [await openEd('2'), await openEd('1')];
	for (const e of [older, closing]) await e.store.decksReady();
	const files = async () => (await new DeckVault({ vault: older.handle, slot: 7 }).fullText(ID)) ?? '';
	closing.stall(/head\.json$/);
	closing.type('cut off');
	closing.save();
	await vi.waitFor(async () => expect(await files()).toContain('cut off'), WAIT);
	await closing.close();
	eds = [older];
	const opening = await openEd('3');
	expect(opening.src(), 'it starts from the closed tab’s text').toContain('cut off');
	const saved = older.stall(/^Decks\//); // its line is in the files, deck.md still the old text
	older.type('from the older tab');
	older.save();
	await vi.waitFor(async () => expect(await files()).toContain('from the older tab'), WAIT);
	await opening.store.decksReady();
	saved();
	const deck = await reopened();
	once(deck, ['from the older tab', 'cut off']);
});

it("a tab that just opened types before its vault code loads, and another tab saves: it is open, so its line stays its own", async () => {
	const one = await openEd('1');
	one.attach();
	await one.store.decksReady();
	importTurns = () => 4000;
	const two = await openEd('2');
	two.type('from the new tab');
	two.save();
	one.type('from the open tab');
	one.save();
	await one.store.deckVaultSettled();
	expect(one.store.loadSource(ID)).not.toContain('from the new tab');
	importTurns = () => 0;
	once(await reopened(), ['from the new tab', 'from the open tab']);
});

it.each([true, false])("a tab opened on a line another tab is still saving deletes that line: it stays gone (its editor listens before the delete: %s)", async (listens) => {
	const { one, two, release } = await borrowed();
	if (listens) two.attach();
	await two.store.decksReady();
	await tick(200);
	expect(two.src(), 'the older file does not take the line off the screen').toContain('from A');
	two.edit('from A', null);
	two.attach();
	two.save();
	await tick(200);
	release();
	expect(count(await reopened(), 'from A')).toBe(0);
	expect(one.src()).not.toContain('from A');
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

// ── One tab, reloaded and switched between decks, with an entry of a closed page waiting ──
const idle = async (e: Ed) => { await e.store.decksReady(); await e.store.deckVaultSettled(); await tick(80); await e.store.deckVaultSettled(); };
const vaultNow = async () => { const v = await openVault({ ...shared }); const t = (await new DeckVault({ vault: v, slot: 7 }).readDeck(ID)) ?? ''; await v.close?.(); return t; };
const waitingKeys = () => [...mem.keys()].filter((k) => /^feybon-studio-(typed|early)-/.test(k));
/** One saved line more, so START is no longer the deck's first version; then a page that comes to the deck from another one, as a switch does. */
async function evolvedThenSwitchedTo() {
	await laterDeck();
	const a = await openEd('1'); await idle(a); a.type('evolved'); a.save(); await idle(a);
	a.store.saveActiveDeck(LATER, 0); await idle(a); await a.close();
	const q = await openEd('q', LATER); await idle(q);
	q.store.saveActiveDeck(ID, 0); await idle(q); await q.close(); eds = [];
	expect(await vaultNow()).toContain('evolved');
}


it('one tab, any order of typing, restoring, cutting off, switching decks and deleting with Undo: the deck is what was saved last', async () => {
	const wrong: string[] = [];
	for (const seed of seeds(60)) {
		await freshDeck(); const rnd = random(seed); const turns = random(seed + 0.5); importTurns = () => Math.floor(turns() * 60);
		await laterDeck();
		const log: string[] = []; const versions = [START]; let saved = START; let n = 0; let boot = ID;
		let e = await openEd('1'); let here = true;
		const say = (x: string) => log.push(x);
		const allText = async () => { if (!here) { e.store.saveActiveDeck(ID, 0); boot = ID; e.put(e.store.deckSourceFor({ id: ID } as never)); here = true; say('back'); } };
		for (let step = 0; step < 16; step++) {
			const roll = rnd();
			if (roll < 0.25) { if (here) { e.type(`l${n++}`); e.save(); saved = e.src(); versions.push(saved); say('type'); } }
			else if (roll < 0.35) { const ls = saved.split('\n').filter((l) => /^(l|x|y)/.test(l)); if (here && ls.length) { const l = ls[Math.floor(rnd() * ls.length)]; e.edit(l, null); e.save(); saved = e.src(); versions.push(saved); say(`del ${l}`); } }
			else if (roll < 0.5) { if (here) { const v = Math.floor(rnd() * versions.length); e.put(versions[v]); e.save(); saved = e.src(); say(`restore v${v}`); } }
			else if (roll < 0.62) { if (here) { await e.store.decksReady(); e.store.saveActiveDeck(LATER, 0); boot = LATER; here = false; say('away'); } }
			else if (roll < 0.7) await allText();
			else if (roll < 0.76) { if (here) { await e.store.decksReady(); e.store.stageDeckDelete(ID); e.store.saveActiveDeck(LATER, 0); await tick(Math.floor(rnd() * 40)); e.store.restoreDeckDelete(ID); e.store.saveActiveDeck(ID, 0); e.put(e.store.deckSourceFor({ id: ID } as never)); say('undo'); } }
			else if (roll < 0.82) { await idle(e); say('idle'); }
			else {
				if (rnd() < 0.5) { e.stall(rnd() < 0.5 ? 'wait' : /head\.json$|Decks/); if (here) { e.type(`l${n++}`); e.save(); saved = e.src(); versions.push(saved); } say('stalled'); await tick(Math.floor(rnd() * 200)); }
				await e.close(); eds = []; e = await openEd('1', boot); say('reload');
				if (boot === LATER) { await e.store.decksReady(); await e.store.deckVaultSettled(); here = false; }
				else { here = true; if (e.src() !== saved) { wrong.push(`seed ${seed} start shows ${JSON.stringify(e.src())} not ${JSON.stringify(saved)}: ${log.join(', ')}`); break; } e.attach(); }
			}
			await tick(Math.floor(rnd() * 60));
		}
		await idle(e); await e.close(); eds = [];
		const next = await openEd('1'); await idle(next); await next.close(); eds = [];
		const got = await vaultNow();
		if (got !== saved) wrong.push(`seed ${seed}: ${JSON.stringify(got)} not ${JSON.stringify(saved)}: ${log.join(', ')}`);
	}
	
	expect([wrong.length, ...wrong.slice(0, 6)]).toEqual([0]);
}, 95_000);

it.each([['deleted', null], ['changed', 'x two']] as const)('one tab: a line %s, the page closed mid-save, the next page saves it; later the old line is put back: it stays', async (_, to) => {
	await evolvedThenSwitchedTo();
	const p1 = await openEd('1');
	const before = p1.src();
	p1.stall('wait'); p1.edit('x', to); p1.save(); await tick(100); await p1.close(); eds = [];
	const p2 = await openEd('1'); await idle(p2); await p2.close(); eds = [];
	expect(count(await vaultNow(), 'x'), 'the edit was taken in').toBe(0);
	const p3 = await openEd('1'); p3.attach(); await idle(p3);
	p3.put(before); // an earlier version restored
	p3.save(); await idle(p3);
	expect(count(await vaultNow(), 'x'), 'put back and saved').toBe(1);
	p3.type('later'); p3.save(); await idle(p3);
	once(await reopened(), ['x', 'later']);
});

/** One tab, come to the deck by a switch and reloaded: a line, then a second one while the first is landing, then closed. */
async function twoLinesCutOff(): Promise<void> {
	await evolvedThenSwitchedTo();
	const p = await openEd('1');
	p.stall(/head\.json$/); // the first landing is slow
	p.type('first'); p.save();
	await expect.poll(async () => (await new DeckVault({ vault: p.handle, slot: 7 }).fullText(ID))?.includes('first')).toBe(true);
	p.type('second'); p.save(); await tick(100);
	await p.close(); eds = [];
}
it('typed on at once on the next page: every line is there once', async () => {
	await twoLinesCutOff();
	const n = await openEd('1'); n.attach();
	once(n.src(), ['first', 'second']);
	n.type('third'); n.save();
	once(await reopened(), ['first', 'second', 'third']);
});
it('nothing typed on the next page: both lines are on its screen and in the vault', async () => {
	await twoLinesCutOff();
	const n = await openEd('1'); n.attach();
	once(n.src(), ['first', 'second']);
	await idle(n);
	once(await vaultNow(), ['first', 'second']);
	once(n.src(), ['first', 'second']);
});

/** A line landing, a second one saved, the deck deleted and brought back by Undo. `version`: the text before both; `go`: the
 *  landing goes on. */
async function deletedMidSave(p: Awaited<ReturnType<typeof openEd>>) {
	p.type('zero'); p.save(); await idle(p); // the deck's doc is open
	const version = p.src();
	const go = p.stall(/^Decks\//);
	p.type('first'); p.save(); await tick(200); // landing, held at deck.md
	p.type('second'); p.save();
	p.store.stageDeckDelete(ID); p.store.saveActiveDeck(LATER, 0);
	p.store.restoreDeckDelete(ID); p.store.saveActiveDeck(ID, 0);
	p.put(p.store.deckSourceFor({ id: ID } as never));
	return { version, go };
}
it('one tab: a line landing, a second one saved, the deck deleted and brought back by Undo: the second line never leaves the screen', async () => {
	const p = await openEd('1'); await idle(p); p.attach();
	const { go } = await deletedMidSave(p);
	once(p.src(), ['first', 'second']);
	const seen: string[] = []; p.store.onDeckMerged((e) => seen.push(e.text));
	go(); await idle(p);
	expect(seen.filter((t) => !t.includes('second')), 'texts given to the editor without the second line').toEqual([]);
});
it('the same, and a version put back at that moment: the deck is that version', async () => {
	const p = await openEd('1'); await idle(p); p.attach();
	const { version, go } = await deletedMidSave(p);
	let restored = false;
	p.store.onDeckMerged(() => { if (!restored) { restored = true; p.put(version); p.save(); } });
	go(); await idle(p);
	if (!restored) { p.put(version); p.save(); await idle(p); }
	expect(await vaultNow()).toBe(version);
});

it('a line cut off mid-save, the Studio opened again after eight days and closed before it saved: the next page has the line', async () => {
	const a = await openEd('1'); await idle(a);
	a.stall('wait'); a.type('cut off'); a.save(); await tick(100); await a.close(); eds = [];
	const keys = waitingKeys();
	aWeekGoesBy();
	const p = await openEd('1');
	expect(p.src()).toContain('cut off');
	// Its phone is slow: the vault answers nothing more from the moment the record is dropped.
	const remove = localStorage.removeItem;
	let hit = false;
	localStorage.removeItem = (k: string) => { if (keys.includes(k) && !hit) { hit = true; p.stall('wait'); } remove.call(localStorage, k); };
	void p.store.decksReady().catch(() => {});
	await tick(400);
	localStorage.removeItem = remove;
	
	await p.close(); eds = [];
	await laterDeck();
	const n = await openEd('1'); n.attach(); await idle(n);
	n.store.saveActiveDeck(LATER, 0); await idle(n); await n.close(); eds = [];
	once(await vaultNow(), ['cut off']);
	once(await reopened(), ['cut off']);
});

it('a 300 KB deck typed in at once and closed mid-save: the next page starts with its text', async () => {
	await laterDeck();
	const a = await openEd('1'); await idle(a); a.put(`${a.src()}${'some words on a line\n'.repeat(14_500)}`); a.save(); await idle(a);
	a.store.saveActiveDeck(LATER, 0); await idle(a); await a.close();
	const q = await openEd('q', LATER); await idle(q); q.store.saveActiveDeck(ID, 0); await idle(q); await q.close(); eds = [];
	const p = await openEd('1'); expect(p.store.loadSource(ID)?.length).toBeGreaterThan(280_000);
	p.stall('wait'); p.type('early'); p.save(); await tick(100); await p.close(); eds = [];
	const n = await openEd('1');
	expect(n.store.loadSource(ID) ?? 'nothing to show').toContain('early');
});

it("an open tab that saved, then heard another's line: a third tab closes mid-save, and its line shows here", async () => {
	const [a, b, c] = [await openEd('1'), await openEd('2'), await openEd('3')];
	for (const e of [a, b, c]) { e.attach(); await idle(e); }
	a.type('from A'); a.save(); await idle(a);
	b.type('from B'); b.save(); await idle(b);
	await vi.waitFor(() => expect(a.src()).toContain('from B'), WAIT);
	await idle(c);
	c.stall('wait'); c.type('from C'); c.save(); await tick(100); await b.close(); await c.close(); eds = [a];
	await tick(400); await idle(a);
	expect(await vaultNow()).toContain('from C');
	expect(a.src()).toContain('from C');
});

it('a line heard from another tab, a line typed on it and cut off, saved by the next page and deleted there: it stays gone', async () => {
	const [one, two] = [await openEd('1'), await openEd('2')];
	one.attach(); two.attach();
	await Promise.all([one.store.decksReady(), two.store.decksReady()]);
	await tick(200);
	one.type('from A'); one.save();
	await vi.waitFor(() => expect(two.src()).toContain('from A'), WAIT);
	await tick(200);
	two.stall('wait');
	two.type('cut off'); two.save();
	await two.close(); await one.close(); eds = [];
	const next = await openEd('1');
	next.attach();
	await next.store.decksReady(); await settle();
	expect(next.src()).toContain('cut off');
	next.edit('cut off', null); next.save();
	await settle();
	expect(next.src()).not.toContain('cut off');
	await next.close(); eds = [];
	expect(await reopened()).not.toContain('cut off');
});

/** A tab with 'from a closed tab' in its doc and not on its screen. */
async function behind(): Promise<Ed> {
	const one = await openEd('1'); await idle(one); // never attached: its editor hears of no other page's line
	const other = await openEd('2');
	other.stall('wait'); other.type('from a closed tab'); other.save(); await tick(20); await other.close();
	one.type('mine'); one.save(); await idle(one); await tick(50); await idle(one);
	expect(one.src()).not.toContain('from a closed tab');
	expect(await vaultNow()).toContain('from a closed tab');
	return one;
}
it.each([['the one that deleted it', true], ['the one that typed it', false]])('a line typed on an empty screen that no doc ever was, and deleted in a second tab before it was saved, %s saves first: it stays gone', async (_who, deleterFirst) => {
	const one = await behind();
	one.stall('wait'); one.put(''); one.save(); await tick(20); await one.close();
	const typist = await openEd('4');
	expect(typist.src()).toBe('');
	const go = typist.stall('wait');
	typist.put('typed here\n'); typist.save();
	const deleter = await openEd('5');
	expect(deleter.src()).toBe('typed here\n');
	const goToo = deleter.stall('wait');
	deleter.put(''); deleter.save();
	for (const [e, on] of deleterFirst ? [[deleter, goToo], [typist, go]] as const : [[typist, go], [deleter, goToo]] as const) { on(); await idle(e); await tick(50); }
	await typist.close(); await deleter.close();
	eds = [];
	const deck = await reopened();
	expect(deck).not.toContain('typed here');
	expect(deck).toContain('from a closed tab');
});

it('typed on the text of a tab whose screen is behind its doc, and closed at once: the line is there, and the one not shown too', async () => {
	const one = await behind();
	const go = one.stall('wait'); one.type('more'); one.save(); await tick(20);
	const next = await openEd('3');
	expect(next.src()).not.toContain('from a closed tab');
	next.stall('wait'); next.type('typed there'); next.save(); await tick(20); await next.close();
	go(); await idle(one); one.type('and more'); one.save(); await idle(one); await one.close(); eds = [];
	once(await reopened(), ['mine', 'more', 'and more', 'typed there', 'from a closed tab']);
});

// ── A new deck, before anything of it is saved ──
/** Tab 1 with a new, empty deck. */
/** The deck saved as `text`, and two tabs on it that have read the vault; `hears`: whether each one's editor listens yet. */
async function twoOn(text: string, hears: [boolean, boolean] = [true, true]): Promise<[Ed, Ed]> {
	const first = await openEd('0');
	await idle(first);
	saveOn(first, ID, text);
	await idle(first);
	await first.close();
	eds = [];
	const two: [Ed, Ed] = [await openEd('1'), await openEd('2')];
	for (const [i, e] of two.entries()) {
		if (hears[i]) e.attach();
		await idle(e);
	}
	return two;
}
const saves = (e: Ed, text: string) => { e.put(text); e.save(); };
it.each([
	['a line put above the last one, which goes on', '# A\n\none\ntwo', '# A\n\none\ntwo more', '# A\n\none\nnew\ntwo', '# A\n\none\nnew\ntwo more'],
	['a line put below the last one, which goes on', '# A', '# A big', '# A\n- one', '# A big\n- one'],
	['a line put below a heading that changes', '# A\n\n## Costs\n- rent\n', '# A\n\n## Costs in 2027\n- rent\n', '# A\n\n## Costs\n- wages\n- rent\n', '# A\n\n## Costs in 2027\n- wages\n- rent\n'],
	['a line put above a heading that changes', '# A\n\n## Costs\n- rent\n', '# A\n\n## Costs in 2027\n- rent\n', '# A\n\nnew\n## Costs\n- rent\n', '# A\n\nnew\n## Costs in 2027\n- rent\n'],
])('two tabs, neither has seen the other: %s, and each line stays where it was put', async (_what, was, one, two, both) => {
	for (const hears of [true, false]) for (let i = 0; i < 12; i++) {
		await freshDeck();
		const [a, b] = await twoOn(was, [hears, hears]);
		const go = [a.stall('wait'), b.stall('wait')];
		saves(a, one);
		saves(b, two);
		await tick(40);
		for (const g of i % 2 ? go : go.reverse()) { g(); await tick(i * 10); }
		expect(await reopened(), `listening: ${hears}, order ${i}`).toBe(both);
	}
}, 120_000);
// ── One change that comes to two tabs: one live session open in both, one Replace all in each ──
const SHARED = '---\ntheme: feybon\n---\n# Alpha\n\n- same word\n- two\n';
it.each([
	['a word changed', '- same word', '- SAME word'],
	['a line that goes on', '- same word', '- same word more'],
	['a new line', '- two', '- two\n- three'],
	['a line written again', '- same word', '- all new text'],
	['a line taken out', '- same word\n', ''],
	['front matter added', 'theme: feybon', 'theme: feybon\npaginate: true'],
	['a word on the empty last line', '- two\n', '- two\nnew words'],
	['a word there, Enter and another', '- two\n', '- two\nnew words\nmore'],
	['Enter alone', '- two\n', '- two\n\n'],
])('the same change in two tabs, %s: it is there once', async (_, from, to) => {
	const want = SHARED.replace(from, to);
	for (const gap of [0, 2, 10, 60, null]) {
		await freshDeck();
		const [a, b] = await twoOn(SHARED);
		a.put(want);
		b.put(want);
		a.save();
		if (gap !== null) await tick(gap);
		b.save();
		if (gap === null) { await b.close(); eds = [a]; } // closed with its save under way
		expect(await reopened(), `the second save ${gap ?? 'closes'}`).toBe(want);
	}
}, 60_000);
it.each([
	['in a new line', '- two\n- new line\n', '- two\n- new Z line\n'],
	['behind it', '- two\n- new line\n', '- two\n- new lineZ\n'],
	['in a changed line', '- two more words\n', '- two more Zwords\n'],
])('the same change in two tabs, and one goes on typing before it has the other’s, %s: once, with what was typed', async (_, both, more) => {
	for (const gap of [0, 1, 2, 10]) for (const later of [true, false]) {
		await freshDeck();
		const [a, b] = await twoOn(SHARED);
		const text = SHARED.replace('- two\n', both);
		b.put(text);
		saves(a, text);
		if (!later) b.save();
		await tick(gap);
		saves(a, a.src().replace(both, more));
		await tick(3);
		b.save();
		expect(await reopened(), `gap ${gap}, ${later}`).toBe(SHARED.replace('- two\n', more));
	}
}, 60_000);
it.each([false, true])('two changes, one after the other, each reaching three tabs at once (one closes after its save: %s): each is there once', async (closes) => {
	// The second tab takes out its copy for the first one's, so the third may not take the first one's out again, and what stands
	// behind a copy that went is the same change as what stands behind the one that stayed (#4693).
	const texts = ['- one line\n', '- one line\n- new line\n'].map((t) => SHARED.replace('- two\n', `${t}- two\n`));
	for (const seed of seeds(60, [81, 1169])) {
		const r = random(seed);
		const some = () => Math.floor(r() * (r() < 0.5 ? 3 : 80));
		await freshDeck();
		const tabs = [...(await twoOn(SHARED)), await openEd('3')];
		tabs[2].attach();
		await idle(tabs[2]);
		for (const [round, text] of texts.entries()) {
			for (const [i, e] of [...tabs].sort(() => r() - 0.5).entries()) {
				saves(e, text);
				await tick(some());
				if (!closes || !round || i !== 1) continue;
				eds = eds.filter((x) => x !== e);
				await e.close();
			}
			await tick(Math.floor(r() * 300));
		}
		expect(await reopened(), `seed ${seed}`).toBe(texts[1]);
	}
}, 120_000);
it('the same line in two tabs, saved by both and then taken out in one: it stays gone', async () => {
	for (const last of [0, 1]) {
		await freshDeck();
		const two = await twoOn(SHARED);
		for (const e of two) saves(e, SHARED.replace('- two\n', '- two\n- new line\n'));
		for (const e of two) await idle(e);
		saves(two[last], SHARED);
		await idle(two[last]);
		saves(two[1 - last], two[1 - last].src().replace('- two\n', '- two more\n'));
		expect(await reopened(), `tab ${last}`).toBe(SHARED.replace('- two\n', '- two more\n'));
	}
}, 60_000);
it('one live session in two tabs, each saving every line that comes in: each line is there once', async () => {
	for (const seed of seeds(12, [184])) {
		const r = random(seed);
		await freshDeck();
		const [a, b] = await twoOn(START);
		let text = START;
		for (let i = 0; i < 6; i++) {
			text = text.replace('\nx\n', `\nx\nline ${i}\n`);
			const [first, second] = r() < 0.5 ? [a, b] : [b, a];
			a.put(text);
			b.put(text);
			first.save();
			await tick(Math.floor(r() * 12));
			second.save();
			await tick(Math.floor(r() * 400));
		}
		expect(await reopened(), `seed ${seed}`).toBe(text);
	}
}, 60_000);

it('a tab that saves again with nothing new, and is stopped in each save, still shows what the other tab typed', async () => {
	await freshDeck();
	const [a, b] = await twoOn(START);
	let stops = 0;
	let go = () => {};
	locks.stopAt((tab, name) => {
		if (tab !== a.tab || !name.startsWith('feybon-deck-doc:')) return;
		stops++;
		return new Promise<void>((r) => { go = r; });
	});
	a.type('from one');
	a.save();
	await expect.poll(() => stops, WAIT).toBe(1);
	a.store.saveSource(ID, a.src(), { fromShell: true }); // as the page does when it hides
	b.type('from two');
	b.save();
	go(); // the first save ends; the tab is stopped in the next one, should it start one
	await expect.poll(() => a.src(), WAIT).toContain('from two');
	locks.stopAt(null);
	go();
	expect(await reopened()).toBe(a.src());
});

it('one text comes to both tabs, and one types a letter in it before the other has saved: both are there once', async () => {
	for (const gap of [0, 5, 20, 80]) {
		await freshDeck();
		const [a, b] = await twoOn(START);
		const text = START.replace('y\n', 'y\nnew line\n');
		a.put(text);
		b.put(text);
		a.save();
		await tick(gap);
		saves(a, a.src().replace('new line', 'new Z line'));
		await tick(3);
		b.save();
		expect(await reopened(), `gap ${gap}`).toBe(text.replace('new line', 'new Z line'));
	}
});

it.each([['a line taken out', '- two\n', ''], ['a line put in', '- two\n', '- two\n- new\n'], ['a word changed', '- two\n', '- other\n']])('%s and its page closed before the save: saved by the next page and put back there, it stays as it was put back', async (_, from, to) => {
	await freshDeck();
	const [x] = await twoOn(SHARED);
	await x.close();
	for (const e of eds) if (e !== x) await e.close();
	importTurns = () => 400;
	const a = await openEd('1');
	a.stall('wait');
	saves(a, a.src().replace(from, to));
	await tick(5);
	await a.close();
	importTurns = () => 0;
	const b = await openEd('2');
	b.attach();
	await idle(b);
	saves(b, b.src());
	await idle(b);
	expect(b.src()).toBe(SHARED.replace(from, to));
	saves(b, SHARED);
	await idle(b);
	await b.close();
	eds = [];
	for (const n of ['3', '4']) {
		const c = await openEd(n);
		c.attach();
		await idle(c);
		saves(c, c.src().replace('# ', `# ${n}`));
		await idle(c);
		await c.close();
		eds = [];
	}
	expect(await vaultNow()).toBe(SHARED.replace('# ', '# 43'));
});

it('a second tab opened on a line the first is still saving: the line never leaves its screen, whatever it reads meanwhile', async () => {
	const a = await openEd('1');
	a.attach();
	await idle(a);
	const go = a.stall('wait');
	saves(a, START.replace('x\n', 'x\nstill saving\n'));
	const b = await openEd('2');
	expect(count(b.src(), 'still saving')).toBe(1);
	b.attach();
	for (let k = 0; k < 60; k++) {
		if (k % 20 === 19) b.hide()(); // it reads the deck again
		await tick(5);
		expect(count(b.src(), 'still saving'), `turn ${k}`).toBe(1);
	}
	go();
	await idle(a);
	once(await reopened(), ['still saving']);
});
it('an older version’s copy of a new deck, which kept the base it had before its first save: what was typed after that save is there', async () => {
	mem.set('feybon-studio-unsaved', JSON.stringify({ [ID]: { text: START.replace('y\n', 'y\ntyped later\n'), base: sumOf(''), by: 'feybon-tab-gone' } }));
	const a = await openEd('1');
	a.attach();
	await idle(a);
	expect(await vaultNow()).toBe(START.replace('y\n', 'y\ntyped later\n'));
});

// ── A page that was hidden ──
it('a line the store refused is saved when the page is shown again, with nothing typed', async () => {
	const a = await openEd('1');
	a.attach();
	await idle(a);
	const room = a.stall('fail');
	saves(a, START.replace('x\n', 'x\nrefused\n'));
	await idle(a);
	room();
	a.hide()();
	await idle(a);
	expect(count(await vaultNow(), 'refused')).toBe(1);
});
it('a new deck whose first save the store refused is saved when the page is shown again, with nothing typed', async () => {
	const a = await openEd('1');
	a.attach();
	await idle(a);
	const room = a.stall('fail');
	const id = a.go(a.store.createDeck('Made', '# Made\n').id);
	saves(a, '# Made\n\nrefused\n');
	await idle(a);
	room();
	a.hide()();
	await idle(a);
	const v = await openVault({ ...shared });
	expect(await new DeckVault({ vault: v, slot: 7 }).readDeck(id)).toBe('# Made\n\nrefused\n');
	await v.close?.();
});
it('a tab typed and closed while this page was hidden: its line is here when the page is shown again', async () => {
	const a = await openEd('1');
	a.attach();
	await idle(a);
	const b = await openEd('2');
	b.attach();
	await idle(b);
	const show = a.hide();
	b.stall('wait');
	saves(b, START.replace('y\n', 'y\nfrom B\n'));
	await tick(10);
	await b.close();
	eds = [a];
	show();
	await vi.waitFor(() => expect(count(a.src(), 'from B')).toBe(1), WAIT);
});
it.each([0, 5, 20, 60])('a page hidden while its save is out, which saves the same text once more: another tab’s line comes on its screen (%i turns later)', async (gap) => {
	const [a, b] = await twoOn(START);
	const go = a.stall(/\.md$/);
	saves(a, START.replace('x\n', 'x\nfrom A\n'));
	await tick(gap);
	a.store.saveSource(ID, a.src(), { fromShell: true });
	saves(b, b.src().replace('y\n', 'y\nfrom B\n'));
	await tick(30);
	a.store.saveSource(ID, a.src(), { fromShell: true });
	go();
	await idle(a);
	await idle(b);
	await vi.waitFor(() => once(a.src(), ['from A', 'from B']), WAIT);
});

// ── What a closed tab left, days later or damaged ──
/** `deck` too in the deck list. */
const list = (deck: string) => mem.set('feybon-studio-deck-index', JSON.stringify([...JSON.parse(mem.get('feybon-studio-deck-index') ?? '[]'), { id: deck, title: 'Beta', builtin: false, vault: true }]));
/** The next page shows `id`, goes to another deck and closes: its startup copy holds that one. */
async function shownThenLeft(id: string): Promise<string> {
	const b = await openEd('2', id, id);
	const text = b.src();
	b.attach();
	await idle(b);
	b.go(LATER);
	saves(b, `${b.src()}more\n`);
	await idle(b);
	await b.close();
	eds = [];
	return text;
}
it.each(['wait', /base-/, /pending/, /head\.json$/, /\.md$/] as Stall[])('a new deck whose first save stopped at %s, opened again after eight days, and another deck after it: its words stay', async (how) => {
	await laterDeck();
	list(LATER);
	const a = await openEd('1');
	a.attach();
	await idle(a);
	const id = a.go(a.store.createDeck('Made', '# Made\n\none\n').id);
	a.stall(how);
	saves(a, '# Made\n\none word\n');
	await tick(120);
	await a.close();
	eds = [];
	aWeekGoesBy();
	expect(await shownThenLeft(id)).toBe('# Made\n\none word\n');
	expect(await finalText(id)).toBe('# Made\n\none word\n');
});
it.each([
	['cut short', (v: string) => v.slice(0, Math.floor(v.length * 0.7))],
	['emptied', () => ''],
	['without its start', (v: string) => v.slice(9)],
] as const)('what a closed tab left is %s: its words come from the startup copy', async (_, damage) => {
	for (const early of [true, false]) for (const how of ['wait', /pending/] as Stall[]) {
		await freshDeck();
		await laterDeck();
		list(LATER);
		const a = await openEd('1');
		a.attach();
		if (!early) { await idle(a); saves(a, START.replace('\ny\n', '\ny one\n')); await idle(a); }
		a.stall(how);
		saves(a, a.src().replace('\nx\n', '\nx word\n'));
		const text = a.src();
		await tick(150);
		await a.close();
		eds = [];
		const keys = waitingKeys();
		expect(keys.length).toBeGreaterThan(0);
		for (const k of keys) mem.set(k, damage(mem.get(k) as string));
		await shownThenLeft(ID);
		expect(await finalText(ID), `${early} ${String(how)}`).toBe(text);
	}
});
it('a closed tab’s file cannot be read as the next page starts: its saved word stays', async () => {
	const a = await openEd('1');
	a.attach();
	await idle(a);
	saves(a, START.replace('\nx\n', '\nx word\n'));
	await idle(a);
	await a.close();
	eds = [];
	failRead = /pending/;
	const b = await openEd('2');
	b.attach();
	await idle(b);
	failRead = null;
	saves(b, b.src().replace('\ny\n', '\ny other\n'));
	expect(await reopened()).toBe(START.replace('\nx\n', '\nx word\n').replace('\ny\n', '\ny other\n'));
});
it.each([0, 5, 20, 40])('localStorage has room for %s letters more as a deck in its key moves into the vault: the deck stays', async (left) => {
	await inItsKey();
	const a = await openEd('1');
	a.attach();
	await idle(a);
	room = left;
	await a.moveDecksIntoVault({ pack });
	await idle(a);
	await a.close();
	room = Number.POSITIVE_INFINITY;
	eds = [];
	const b = await openEd('2');
	const shown = b.src(); // a page typed in at once saves what it shows
	saves(b, `${shown}\nmore`);
	b.attach();
	expect(await reopened()).toBe(shown ? `${START}\nmore` : START);
});

it('each tab adds a last line, one with keys not saved yet when the other’s comes in: both are lines of their own', async () => {
	for (let i = 0; i < 12; i++) {
		await freshDeck();
		const [a, b] = await twoOn('# A\n\none');
		saves(a, '# A\n\none\ntwo');
		a.put('# A\n\none\ntwo more');
		saves(b, '# A\n\none\nthree');
		await tick(i * 12);
		a.save();
		once(await reopened(), ['one', 'two more', 'three']);
	}
}, 120_000);
it('a tab closes on its new last line; one goes on in it, another that has not seen it goes on above: each line is there once', async () => {
	for (let i = 0; i < 12; i++) {
		await freshDeck();
		const [z, b] = await twoOn('# A\n\none', [true, false]);
		z.stall('wait');
		saves(z, '# A\n\none\ntwo');
		await z.close();
		eds = [b];
		saves(b, '# A\n\none here');
		await tick(37 + (i % 5));
		const a = await openEd('3');
		saves(b, `${b.src()}\nthree`);
		await vi.waitFor(() => expect(a.store.loadSource(ID)).toContain('two'), WAIT);
		a.attach();
		if (!a.src().includes('two')) await vi.waitFor(() => expect(a.src()).toContain('two'), WAIT);
		saves(a, a.src().replace('two', 'two more'));
		once(await reopened(), ['one here', 'two more', 'three']);
	}
}, 120_000);
it.each([false, true])('a line changed and changed back in one tab, gone on in where the editor does not listen yet: it is one line (another line changed too: %s)', async (more) => {
	for (let i = 0; i < 8; i++) {
		await freshDeck();
		const [a, b] = await twoOn('# A\n\none\ntwo\n', [false, true]);
		saves(b, b.src().replace('two', 'two x'));
		await idle(b);
		if (more) saves(b, b.src().replace('one', 'one more'));
		saves(b, b.src().replace('two x', 'two'));
		await idle(b);
		await tick(i * 10);
		saves(a, a.src().replace('two', 'two goes on'));
		expect(await reopened()).toBe(`# A\n\n${more ? 'one more' : 'one'}\ntwo goes on\n`);
	}
}, 120_000);
it('a line changed and changed back in one tab, deleted where the editor does not listen yet: it is gone', async () => {
	for (let i = 0; i < 8; i++) {
		await freshDeck();
		const [a, b] = await twoOn('# A\n\none\ntwo\nthree\n', [false, true]);
		saves(b, b.src().replace('two', 'two x'));
		await idle(b);
		saves(b, b.src().replace('two x', 'two'));
		await idle(b);
		await tick(i * 10);
		saves(a, a.src().replace('two\n', ''));
		expect(await reopened()).toBe('# A\n\none\nthree\n');
	}
}, 120_000);
it('three tabs: two type on the empty last line, one takes it out, none has seen the others: every screen agrees', async () => {
	for (let i = 0; i < 12; i++) {
		await freshDeck();
		const [a, b] = await twoOn('# A\n\nx\n');
		const c = await openEd('3');
		c.attach();
		await idle(c);
		saves(a, '# A\n\nx\np');
		saves(b, '# A\n\nx\nq');
		saves(c, '# A\n\nx');
		await tick(i * 10);
		await settle();
		const screens = eds.map((e) => e.src());
		expect(new Set(screens).size, screens.join('\n=====\n')).toBe(1);
		once(await reopened(), ['x', 'p', 'q']);
	}
}, 120_000);
it.each([0, 3, 30])('an editor that does not listen yet saves three times beside a tab that adds lines (%s turns before the third): no line goes', async (gap) => {
	for (let i = 0; i < 6; i++) {
		await freshDeck();
		const [a, b] = await twoOn('# A\n\none\ntwo\n', [true, false]);
		saves(a, `${a.src()}three\n`);
		saves(b, b.src().replace('one', 'one w1'));
		await idle(b);
		saves(b, b.src().replace('w1', 'w1 w2'));
		saves(a, `${a.src()}four\n`);
		await tick(gap);
		saves(b, b.src().replace('w2', 'w2 w3'));
		await tick(80);
		once(await reopened(), ['one w1 w2 w3', 'two', 'three', 'four']);
	}
}, 120_000);
/** The number in a line `<4> n`. */
const tagOf = (l: string) => /<(\d+)>/.exec(l)?.[1] ?? '';
it.each([['ended', '\n'], ['not ended', '']])('two or three tabs, each going on in its own lines, putting them back as they were, deleting them and bringing them back, in any order (last line %s): each line is there once, as left last, and every screen agrees', async (_ended, end) => {
	for (const seed of seeds(25, FOUND.within)) {
		await freshDeck();
		const ids = vi.spyOn(Math, 'random').mockImplementation(random(seed * 7 + 3)); // the pages'
		const r = random(seed), turns = random(seed + 0.5);
		importTurns = () => Math.floor(turns() * 60);
		const pick = (n: number) => Math.floor(r() * n);
		await twoOn(`# Alpha\n\n<1> a\n<2> b\n<3> c${end}`, [r() < 0.7, r() < 0.7]);
		const line = new Map([['1', '<1> a'], ['2', '<2> b'], ['3', '<3> c']]);
		const owner = new Map<string, Ed>();
		const past = new Map<string, string[]>(); // how each line read before
		const gone = new Map<string, [line: string, ahead: string[]]>(); // taken out, and the lines that were ahead of it
		const again = new Set<string>(); // brought back: a new line to a tab that still shows the old one
		let tabs = 2;
		let tags = 3;
		for (let s = 0; s < 22; s++) {
			if (!eds.length || (eds.length < 3 && r() < 0.15)) {
				const e = await openEd(String(++tabs));
				if (r() < 0.7) e.attach();
			}
			const e = eds[pick(eds.length)];
			const k = r();
			if (k < 0.62) {
				const ls = e.src().split('\n');
				// Lines this tab shows as they are now, and no other open tab goes on in.
				const own = ls.flatMap((l, i) => {
					const t = tagOf(l);
					const by = t && owner.get(t);
					return t && line.get(t) === l && (!by || by === e || !eds.includes(by)) && (!again.has(t) || e.attached()) ? [[i, t, l] as const] : [];
				});
				const back = [...gone].find(([t]) => owner.get(t) === e);
				if (back && r() < 0.5) {
					gone.delete(back[0]);
					again.add(back[0]);
					line.set(back[0], back[1][0]);
					// Where it was, as Undo does: a line moved past another one is a new line to a tab that still shows the old order.
					ls.splice(Math.max(1, ls.findLastIndex((l) => back[1][1].includes(tagOf(l)))) + 1, 0, back[1][0]);
				} else if (r() < 0.2 || !own.length) {
					const t = String(++tags);
					ls.splice(r() < 0.5 ? ls.length - (ls.at(-1) === '' ? 1 : 0) : 2, 0, `<${t}> n`);
					line.set(t, `<${t}> n`);
					owner.set(t, e);
				} else {
					const [i, t, l] = own[pick(own.length)];
					const was = past.get(t) ?? [];
					past.set(t, [...was, l]);
					const now = r() < 0.4 && was.length ? was[pick(was.length)] : [`${l} w${s}`, `${l} w${s}`, `${l} w${s}`, `w${s} ${l}`, l.replaceAll('>', `> w${s}`)][pick(5)];
					owner.set(t, e);
					if (r() < 0.12) {
						gone.set(t, [now, ls.slice(0, i).map(tagOf).filter(Boolean)]);
						ls.splice(i, 1);
						line.delete(t);
					} else {
						ls[i] = now;
						line.set(t, now);
					}
				}
				e.put(ls.join('\n'));
				if (r() < 0.3) await tick(pick(60)); // keys not saved yet while other tabs' lines come in
				e.save();
			} else if (k < 0.72) e.attach();
			else if (k < 0.8) {
				await e.close();
				eds = eds.filter((x) => x !== e);
			} else if (k < 0.9) {
				const go = e.stall('wait');
				await tick(pick(60));
				go();
			}
			await tick(pick(60));
		}
		for (const e of eds) await e.store.decksReady(); // its first read of the store
		await settle();
		await tick(200);
		await settle();
		const screens = new Set(eds.filter((e) => e.attached()).map((e) => e.src()));
		const deck = await reopened();
		ids.mockRestore();
		expect(screens.size, `seed ${seed}: the screens\n${[...screens].join('\n=====\n')}`).toBeLessThan(2);
		expect(deck.split('\n').filter((l) => /<\d+>/.test(l)).sort(), `seed ${seed}\n${deck}`).toEqual([...line.values()].sort());
	}
}, 600_000);

async function newDeck(): Promise<{ a: Ed; id: string }> {
	const a = await openEd('1'); await idle(a);
	const { id } = a.store.createDeck(undefined, undefined, { blank: true });
	a.store.saveActiveDeck(id, 0); await idle(a);
	return { a, id };
}
const showing = async (n: string, id: string) => { const e = await openEd(n, id); await idle(e); return e; };
const saveOn = (e: Ed, id: string, text: string) => e.store.saveSource(id, text, { fromShell: true });
const finalText = async (id: string) => { const e = await showing('last', id); const text = e.store.loadSource(id) ?? ''; await e.close(); return text; };

it('a new deck, its tab closed before its first save, read by the next page and emptied by the one after: nothing deleted comes back', async () => {
	const a = await openEd('1'); await idle(a);
	const { id } = a.store.createDeck(undefined, undefined, { blank: true });
	a.store.saveActiveDeck(id, 0); saveOn(a, id, '# New\n\n- typed first\n'); await a.close();
	const b = await showing('2', id);
	expect(b.store.loadSource(id)).toBe('# New\n\n- typed first\n');
	await b.close();
	const c = await showing('3', id);
	saveOn(c, id, ''); await idle(c);
	saveOn(c, id, '# Fresh\n'); await idle(c); await c.close();
	expect(await finalText(id)).toBe('# Fresh\n');
});
it.each([
	['its line not saved yet', 'wait'],
	['its save holding the deck’s lock', /./],
] as const)('a new empty deck in two tabs: one saves, the other is closed with %s: both lines are there', async (_how, how) => {
	const { a, id } = await newDeck();
	const b = await showing('2', id);
	b.stall(how); saveOn(b, id, '- mine\n'); await tick(200);
	saveOn(a, id, '- theirs\n'); await tick(50); await b.close();
	await idle(a); await a.close();
	once(await finalText(id), ['- mine', '- theirs']);
});
it('a new empty deck typed in by two tabs, both closed before a save: both lines are there', async () => {
	const { a, id } = await newDeck();
	const b = await showing('2', id);
	a.stall('wait'); b.stall('wait'); saveOn(a, id, '- theirs\n'); saveOn(b, id, '- mine\n'); await tick(20);
	await a.close(); await b.close();
	once(await finalText(id), ['- mine', '- theirs']);
});
it.each([['a new empty deck', ''], ['a saved deck', 'first\nsecond\n']])('%s, any order of typing, deleting, emptying, saving, listening, opening and closing: each line saved is there once, and none deleted', async (_what, start) => {
	const wrong: string[] = [];
	for (const seed of seeds(40, FOUND.tabs)) {
		await inItsKey();
		mem.set(`feybon-studio-src-${ID}`, JSON.stringify(start));
		const maker = await openEd('0'); await maker.moveDecksIntoVault({ pack: async () => new Blob(['z']) });
		await idle(maker); await maker.close(); eds = [];
		const rnd = random(seed);
		const turns = random(seed + 0.5);
		importTurns = () => Math.floor(turns() * 60);
		const kept = new Set(start.split('\n').filter((l) => l));
		const gone = new Set<string>();
		const log: string[] = [];
		let tabs = 0;
		const add = async () => { const e = await openEd(String(++tabs)); log.push(`${e.n} opens on ${JSON.stringify(e.src())}`); };
		await add();
		for (let step = 0; step < 18; step++) {
			if (!eds.length || (eds.length < 3 && rnd() < 0.2)) await add();
			const e = eds[Math.floor(rnd() * eds.length)];
			const roll = rnd();
			const save = () => { e.save(); for (const l of e.src().split('\n')) if (l && !gone.has(l)) kept.add(l); log.push(`${e.n} saves ${JSON.stringify(e.src())}`); };
			if (roll < 0.35) { e.put(rnd() < 0.5 ? `line ${step}\n${e.src()}` : `${e.src()}line ${step}\n`); save(); }
			else if (roll < 0.5) {
				const l = e.src().split('\n').find((x) => x);
				if (l) { e.edit(l, null); gone.add(l); kept.delete(l); save(); }
			} else if (roll < 0.55) { for (const l of e.src().split('\n')) if (l) { gone.add(l); kept.delete(l); } e.put(''); save(); }
			else if (roll < 0.75) e.attach();
			else if (roll < 0.85) { await e.close(); eds = eds.filter((x) => x !== e); log.push(`${e.n} closed`); }
			await tick(Math.floor(rnd() * 60));
		}
		const deck = await reopened();
		const bad = [...[...kept].filter((l) => count(deck, l) !== 1).map((l) => `${l}: ${count(deck, l)}`), ...[...gone].filter((l) => count(deck, l)).map((l) => `${l} came back`)];
		if (bad.length) wrong.push(`seed ${seed}, ${bad.join(', ')}${process.env.TABS_LOG ? `\n${log.join('\n')}\nend ${JSON.stringify(deck)}` : ''}`);
	}
	expect([wrong.length, ...wrong.slice(0, 6)]).toEqual([0]);
}, 600_000);

// ── A line still being typed, and the deck a new visitor sees ──
/** A new deck with `text` in it, typed before its empty first version was saved. */
async function typedAhead(text: string) {
	const a = await openEd('1'); await idle(a);
	const go = a.stall('wait');
	const { id } = a.store.createDeck(undefined, undefined, { blank: true });
	a.store.saveActiveDeck(id, 0); saveOn(a, id, text); await tick(40);
	return { a, id, go };
}
it.each([['at its end', 'Hello', 'Hello world'], ['ahead of it', 'Title', '# Title'], ['in its middle', 'Hello world', 'Hello big world']])('a line typed on after a reload, before its first part was saved, %s: it stays one line', async (_where, first, then) => {
	const { a, id } = await typedAhead(first); await a.close();
	const b = await openEd('2', id);
	expect(b.store.loadSource(id)).toBe(first);
	saveOn(b, id, then); await tick(300); await idle(b); await b.close();
	expect(await finalText(id)).toBe(then);
});
it.each(['is gone', 'still closes'])('a deck made with text just before a reload, picked at once from the next page while the old one %s: it opens', async (old) => {
	const a = await openEd('1'); await idle(a);
	a.stall('wait');
	const { id } = a.store.createDeck('Made', '# Made\n\ntyped\n'); await tick(40);
	if (old === 'is gone') await a.close();
	const b = await openEd('2', BUILTIN);
	const open = b.store.deckReadable(id);
	if (old === 'still closes') { await tick(40); await a.close(); }
	await open;
	expect(b.store.loadSource(id)).toBe('# Made\n\ntyped\n');
	await idle(b); await b.close();
	expect(await finalText(id)).toBe('# Made\n\ntyped\n');
});
it('a line typed on in a second tab before the first one saved it: it stays one line', async () => {
	const { a, id, go } = await typedAhead('# Title');
	const b = await openEd('2', id);
	saveOn(b, id, '# Title of the deck'); go(); await idle(a); await tick(300); await idle(b); await a.close(); await b.close();
	expect(await finalText(id)).toBe('# Title of the deck');
});
const BUILTIN = 'welcome';
/** The built-in deck nobody saved, as the shell opens it. */
async function builtin(n: string) {
	const e = await openEd(n, BUILTIN);
	const text = e.store.deckSourceFor({ id: BUILTIN, slides: [] } as never);
	await idle(e);
	return { e, text };
}
it('a built-in deck’s first edit, the page stopped right after the first version was written: the line is there', async () => {
	const { e, text } = await builtin('1');
	const write = e.handle.write.bind(e.handle);
	(e.handle as { write: unknown }).write = async (...x: Parameters<typeof write>) => { const w = await write(...x); return /base-/.test(String(x[0])) ? new Promise(() => {}) : w; };
	saveOn(e, BUILTIN, `${text}\n- mine\n`); await tick(600); await e.close();
	expect(await finalText(BUILTIN)).toBe(`${text}\n- mine\n`);
});
it.each([['both closed before a save', false], ['one saves, the other closed before its save', true]])('a built-in deck nobody saved, typed in in two tabs, %s: both lines are there', async (_how, saves) => {
	const { e: a, text } = await builtin('1');
	const { e: b } = await builtin('2');
	a.stall('wait'); saveOn(a, BUILTIN, `${text}\n- from a\n`); await tick(40);
	if (!saves) b.stall('wait');
	saveOn(b, BUILTIN, `- from b\n\n${text}`); await tick(40);
	await a.close(); if (saves) { await idle(b); await tick(100); await idle(b); } await b.close();
	once(await finalText(BUILTIN), ['- from a', '- from b']);
});
it('a built-in deck, a second tab opened on the first one’s unsaved line and closed at once: all lines are there', async () => {
	const { e: a, text } = await builtin('1');
	const go = a.stall('wait'); saveOn(a, BUILTIN, `${text}\n- from a\n`); await tick(40);
	const b = await openEd('2', BUILTIN); const seen = b.store.loadSource(BUILTIN) ?? '';
	b.stall('wait'); saveOn(b, BUILTIN, `- from b\n\n${seen}`); await tick(40);
	go(); saveOn(a, BUILTIN, `${text}\n- from a\n- more from a\n`); await idle(a); await b.close(); await tick(100); await idle(a); await a.close();
	once(await finalText(BUILTIN), ['- from a', '- more from a', '- from b']);
});
it.each(['a new deck', 'a built-in deck', 'a saved deck'])('%s, one page after another, each stopped at any moment, words typed, cut and moved: the text is what was typed, letter for letter', async (kind) => {
	const wrong: string[] = [];
	for (const seed of seeds(40, FOUND.pages)) {
		await freshDeck();
		const rnd = random(seed);
		const some = <T,>(x: readonly T[]) => x[Math.floor(rnd() * x.length)];
		const maker = await openEd('0');
		if (rnd() < 0.7) await idle(maker);
		const id = kind === 'a new deck' ? maker.store.createDeck(undefined, undefined, { blank: true }).id : kind === 'a saved deck' ? ID : BUILTIN;
		let text = kind === 'a new deck' ? '' : kind === 'a saved deck' ? (maker.store.loadSource(id) ?? '') : maker.store.deckSourceFor({ id, slides: [] } as never);
		maker.store.saveActiveDeck(id, 0);
		await maker.close(); eds = [];
		const log: string[] = [];
		for (let n = 1; n <= 5; n++) {
			const e = await openEd(String(n), id);
			if (rnd() < 0.5) await rest(e);
			if (kind !== 'a built-in deck' && e.store.loadSource(id) === null) await rest(e);
			const seen = e.store.loadSource(id) ?? e.store.deckSourceFor({ id, slides: [] } as never);
			if (seen !== text) { log.push(`page ${n} shows ${JSON.stringify(seen?.slice(-60))}, typed was ${JSON.stringify(text.slice(-60))}`); break; }
			if (rnd() < 0.6) e.stall(some(['wait', 'fail', /base-/, /pending/, /head\.json$/, /\.md$/] as Stall[]));
			for (let k = Math.floor(rnd() * 5); k >= 0; k--) {
				const roll = rnd(), end = text.lastIndexOf('\n') + 1;
				if (roll < 0.45) text += some([' word', 'x', ', and']);
				else if (roll < 0.6) text += `\n- line ${n}.${k}`;
				else if (roll < 0.7) text = `${text.slice(0, end)}# ${text.slice(end)}`;
				else if (roll < 0.8) text = text.slice(0, Math.max(0, text.length - 3));
				else if (roll < 0.87) text = text.slice(0, end);
				else if (roll < 0.95) text = `top ${n}.${k} ${text}`;
				else text = '';
				saveOn(e, id, text);
				log.push(`page ${n} types ${JSON.stringify(text.slice(-60))}`);
				await tick(Math.floor(rnd() * 80));
			}
			await e.close(); eds = [];
		}
		const got = await finalText(id); eds = [];
		if (got !== text || log.at(-1)?.includes(' shows ')) wrong.push(`seed ${seed}: ${JSON.stringify(got.slice(-80))}, not ${JSON.stringify(text.slice(-80))}${process.env.TABS_LOG ? `\n${log.join('\n')}` : ` (${log.at(-1)})`}`);
	}
	expect([wrong.length, ...wrong.slice(0, 6)]).toEqual([0]);
}, 600_000);

// ── Every state a new deck can be in before its first save is done, and everything the next page can do with it ──
const A_LINE = '- typed first';
type Before = (a: Ed) => Promise<string>;
const blank = (a: Ed) => { const { id } = a.store.createDeck(undefined, undefined, { blank: true }); a.store.saveActiveDeck(id, 0); return id; };
const typedThen = (how: Stall, end: string): Before => async (a) => { const id = blank(a); await idle(a); a.stall(how); saveOn(a, id, `# New\n\n${A_LINE}${end}`); await tick(400); return id; };
/** The built-in deck, with a line typed in that is saved as far as `how` lets it. */
const builtinThen = (how: Stall, end: string): Before => async (a) => { const was = a.store.deckSourceFor({ id: BUILTIN, slides: [] } as never); a.store.saveActiveDeck(BUILTIN, 0); a.stall(how); saveOn(a, BUILTIN, `${was}\n${A_LINE}${end}`); await tick(400); return BUILTIN; };
/** What tab one did, and the text the deck has then (null: the built-in deck's, with the line). `end`: whether the line is ended. */
const before = (end: string): [string, string | null, Before][] => [
	['nothing typed, closed at once', '', async (a) => blank(a)],
	['nothing typed, saved', '', async (a) => { const id = blank(a); await idle(a); return id; }],
	['typed and closed in one turn', `# New\n\n${A_LINE}${end}`, async (a) => { const id = blank(a); saveOn(a, id, `# New\n\n${A_LINE}${end}`); return id; }],
	['typed, nothing written', `# New\n\n${A_LINE}${end}`, typedThen('wait', end)],
	['its first save cut off at the first version', `# New\n\n${A_LINE}${end}`, async (a) => { a.stall(/base-/); const id = blank(a); saveOn(a, id, `# New\n\n${A_LINE}${end}`); await tick(400); return id; }],
	['its first save cut off at the pending file', `# New\n\n${A_LINE}${end}`, typedThen(/pending/, end)],
	['its first save cut off at the stamp', `# New\n\n${A_LINE}${end}`, typedThen(/head\.json$/, end)],
	['its first save cut off at deck.md', `# New\n\n${A_LINE}${end}`, typedThen(/\.md$/, end)],
	['its first save refused, storage full', `# New\n\n${A_LINE}${end}`, typedThen('fail', end)],
	['every save refused from the start', `# New\n\n${A_LINE}${end}`, async (a) => { a.stall('fail'); const id = blank(a); await idle(a); saveOn(a, id, `# New\n\n${A_LINE}${end}`); await idle(a); return id; }],
	['typed in three saves, none written', `# New\n\n${A_LINE}\n- two\n- three\n`, async (a) => { const id = blank(a); await idle(a); a.stall('wait'); for (const t of ['', '- two\n', '- two\n- three\n']) { saveOn(a, id, `# New\n\n${A_LINE}\n${t}`); await tick(40); } return id; }],
	['typed and emptied, nothing written', '', async (a) => { const id = blank(a); await idle(a); a.stall('wait'); saveOn(a, id, `# New\n\n${A_LINE}${end}`); await tick(40); saveOn(a, id, ''); await tick(40); return id; }],
	['made with text in it, closed at once', `# Made\n\n${A_LINE}${end}`, async (a) => { const { id } = a.store.createDeck('Made', `# Made\n\n${A_LINE}${end}`); a.store.saveActiveDeck(id, 0); return id; }],
	['made with text, typed in, nothing written', `# Made\n\n${A_LINE}\n- two\n`, async (a) => { a.stall('wait'); const { id } = a.store.createDeck('Made', `# Made\n\n${A_LINE}${end}`); a.store.saveActiveDeck(id, 0); saveOn(a, id, `# Made\n\n${A_LINE}\n- two\n`); await tick(100); return id; }],
	['typed and saved', `# New\n\n${A_LINE}${end}`, async (a) => { const id = blank(a); await idle(a); saveOn(a, id, `# New\n\n${A_LINE}${end}`); await idle(a); return id; }],
	['a built-in deck, typed in, nothing written', null, builtinThen('wait', end)],
	['a built-in deck, its first save cut off at the first version', null, builtinThen(/base-/, end)],
	['a built-in deck, its first save cut off at the pending file', null, builtinThen(/pending/, end)],
	['a built-in deck, its first save cut off at deck.md', null, builtinThen(/\.md$/, end)],
	['a built-in deck, its first save refused, storage full', null, builtinThen('fail', end)],
];
/** `idle`, or a while: a page behind one that holds the deck's lock is never idle. */
const rest = (e: Ed) => Promise.race([idle(e), tick(1500)]);
/** What the next page does with the deck that shows `was`; gives what the deck has to be then (null: deleted). */
const NEXT: [string, (b: Ed, id: string, was: string) => Promise<string | null>][] = [
	['reads', async (_b, _id, was) => was],
	['types on in the line', async (b, id, was) => { const t = was.endsWith('\n') ? `${was.slice(0, -1)} and on\n` : `${was} and on`; saveOn(b, id, t); return t; }],
	['types', async (b, id, was) => { const t = `${was}${was && !was.endsWith('\n') ? '\n' : ''}- next\n`; saveOn(b, id, t); return t; }],
	['types ahead of it', async (b, id, was) => { saveOn(b, id, `- next\n${was}`); return `- next\n${was}`; }],
	['deletes a line', async (b, id, was) => { const t = was.replace(A_LINE, ''); saveOn(b, id, t); return t; }],
	['empties it', async (b, id) => { saveOn(b, id, ''); return ''; }],
	['empties it, then types', async (b, id) => { saveOn(b, id, ''); await rest(b); saveOn(b, id, '# Fresh\n'); return '# Fresh\n'; }],
	['empties it, then puts the text back', async (b, id, was) => { saveOn(b, id, ''); await rest(b); saveOn(b, id, was); return was; }],
	['renames it', async (b, id, was) => { const t = `---\ntitle: Named\n---\n${was}`; saveOn(b, id, t); b.store.syncDerivedTitle(id, 'Named'); return t; }],
	['deletes it', async (b, id) => { b.store.deleteDeck(id); return null; }],
	['deletes it, then Undo', async (b, id, was) => { b.store.stageDeckDelete(id); await tick(30); b.store.restoreDeckDelete(id); return was; }],
	['deletes it, then Undo, then types', async (b, id, was) => { b.store.stageDeckDelete(id); await tick(30); b.store.restoreDeckDelete(id); await rest(b); const now = b.store.loadSource(id) ?? was; const t = `${now}${now && !now.endsWith('\n') ? '\n' : ''}- next\n`; saveOn(b, id, t); return t; }],
	['imports another deck', async (b, _id, was) => { const x = b.store.createDeck('Other', '# Other\n\n- its own\n'); b.store.saveActiveDeck(x.id, 0); side = [x.id, '# Other\n\n- its own\n']; return was; }],
	['makes a second new deck and types in it', async (b, _id, was) => { const x = blank(b); saveOn(b, x, '# Second\n'); side = [x, '# Second\n']; return was; }],
];
let side: [string, string] | null = null;
/** How the two pages meet. */
const MEET = ['after it closed', 'after it closed, before the store is read', 'while it is still open, then it closes'] as const;
it.each(MEET.flatMap((meet) => [[meet, 'ended', '\n'], [meet, 'not ended', '']] as const))('a deck nobody saved, every state before its first save is done, and what the next page does (%s, its last line %s)', async (meet, _ended, end) => {
	const wrong: string[] = [];
	for (const [state, whole, start] of before(end)) for (const [what, next] of NEXT) {
		await freshDeck(); side = null;
		const a = await openEd('1'); await idle(a);
		const id = await start(a);
		const text = whole ?? (a.store.loadSource(id) as string);
		const open = meet.startsWith('while');
		if (!open) { await a.close(); eds = []; }
		const b = await openEd('2', id);
		if (meet !== MEET[1]) await rest(b);
		const shown = b.store.loadSource(id);
		if (!open && meet === MEET[0] && shown !== text) wrong.push(`${state} | shows ${JSON.stringify(shown)}`);
		if (shown === null) await rest(b);
		const was = b.store.loadSource(id) ?? '';
		const want = await next(b, id, was);
		if (open) { await tick(100); await a.close(); }
		await idle(b); await b.close(); eds = [];
		const c = await openEd('3', id); await idle(c); await c.close(); eds = [];
		const last = await openEd('4', id); await idle(last);
		const listed = (JSON.parse(mem.get('feybon-studio-deck-index') ?? '[]') as { id: string }[]).some((e) => e.id === id);
		const got = listed ? (last.store.loadSource(id) ?? null) : null;
		// Beside an open tab, or read too early, the page can have worked on less than there is: then what counts is that no line of either is lost or doubled.
		const loose = open || was !== text;
		const lines = (t: string) => t.split('\n').filter((l) => l).sort();
		const typed = lines(want ?? '').filter((l) => count(want as string, l) > count(was, l));
		let bad = '';
		if (!loose) bad = got === want ? '' : 'differs';
		else if (lines(text).some((l) => count(got ?? '', l) > Math.max(count(text, l), count(want ?? '', l)))) bad = 'doubled';
		else if (was === text && !(open && what.includes('Undo, then types'))) bad = lines(got ?? 'none').join('|') === lines(want ?? 'none').join('|') ? '' : 'not what it left';
		else if (what !== 'deletes it' && lines(text).some((l) => count(got ?? '', l) < count(text, l))) bad = 'lost';
		else if (typed.some((l) => count(got ?? '', l) !== count(want as string, l))) bad = 'lost what the next page typed';
		const tail = (t: string | null) => JSON.stringify(t && t.length > 90 ? `…${t.slice(-90)}` : t);
		if (bad) wrong.push(`${state} | ${what}: ${bad}; page 2 saw ${tail(was)}, wanted ${tail(want)}, got ${tail(got)}`);
		if (side && last.store.loadSource(side[0]) !== side[1]) wrong.push(`${state} | ${what}: the other deck is ${JSON.stringify(last.store.loadSource(side[0]))}`);
		await last.close();
	}
	expect(wrong).toEqual([]);
}, 600_000);
it.each(['\n', ''])('the store refuses the words of an open tab: a second tab shows them, goes on in them, and they are there once when the first has room or closes (deck ends with %j)', async (end) => {
	const words = `# New\n\n${A_LINE}${end}`;
	for (const typesOn of [false, true]) for (const then of ['room', 'closes'] as const) {
		await freshDeck();
		const a = await openEd('1');
		await idle(a);
		const id = blank(a);
		await idle(a);
		const room = a.stall('fail');
		saveOn(a, id, words);
		await idle(a);
		const b = await openEd('2', id);
		await rest(b);
		expect(b.store.loadSource(id), `${then}: the second tab`).toBe(words);
		if (typesOn) saveOn(b, id, `- mine\n${words}`);
		await rest(b);
		if (then === 'closes') {
			await a.close();
			eds = eds.filter((e) => e !== a);
		} else {
			room();
			saveOn(a, id, `${words}${end ? '' : '\n'}- more\n`);
			await idle(a);
		}
		await vi.waitFor(async () => {
			await idle(b);
			once(b.store.loadSource(id) as string, ['# New', A_LINE, ...(typesOn ? ['- mine'] : []), ...(then === 'room' ? ['- more'] : [])]);
		}, WAIT);
		const last = await openEd('3', id);
		await idle(last);
		expect(last.store.loadSource(id), `${then}: opened after`).toBe(b.store.loadSource(id));
	}
}, 60_000);
it('a tab saves the text it opened, unchanged, after another tab went on: the save is done, and it shows what the other typed', async () => {
	const a = await openEd('1');
	await idle(a);
	a.type('from A');
	a.save();
	await idle(a);
	const boot = mem.get('feybon-studio-boot-src') as string;
	a.type('more from A');
	a.save();
	await idle(a);
	mem.set('feybon-studio-boot-src', boot); // the copy a tab opens on can be older than the store
	const b = await openEd('2');
	expect(b.src()).not.toContain('more from A');
	b.put(b.src());
	b.save();
	b.attach();
	await idle(b);
	expect(b.src()).toContain('more from A');
});

// ── Letters typed at random in one to three tabs, on every kind of deck, with tabs stopped, closed and opened again ──
// The long run: SEEDS=4000 SEED_FROM=60000 npx vitest run src/components/studio/two-tabs-start.test.ts -t 'typed at random'
const isLetter = (c: string) => c >= '\u4e00' && c <= '\u9fff';
const lettersOf = (text: string) => [...text].filter(isLetter);
/** What was typed, and what of it must be in the deck at the end. No letter is typed twice, so one that is there twice was
 *  doubled, and one that is not there was lost or deleted. */
class Typed {
	private next = 0x4e00;
	/** `maybe`: its tab closed before it saved, or one tab deleted it while another put it back. */
	private readonly fate = new Map<string, 'in' | 'out' | 'maybe'>();
	private readonly deletedBy = new Map<string, Set<string>>();
	/** Each tab's letters typed and deleted since its last save. */
	private readonly unsaved = new Map<Ed, { put: Set<string>; cut: Set<string> }>();
	private readonly undone = new Set<string>();
	/** Typed in two tabs at once: taken out in one before both were saved, it can stay, for the other tab's own is no copy then. */
	private readonly twice = new Set<string>();
	/** Letters typed side by side, and those a person parted with Enter. */
	private readonly pairs: string[] = [];
	private readonly parted = new Set<string>();
	/** Letters that were on one line on some screen (union-find). A person who joins two lines ends that check. */
	private readonly line = new Map<string, string>();
	private joined = false;
	/** The built-in deck they are typed in. */
	own = '';

	word(n: number): string {
		const w = this.letters(n);
		for (let i = 1; i < n; i++) this.pairs.push(w[i - 1] + w[i]);
		return w;
	}
	letters = (n: number): string => Array.from({ length: n }, () => String.fromCharCode(this.next++)).join('');
	start(text: string): void {
		for (const c of lettersOf(text)) this.fate.set(c, 'in');
		this.shown(text);
	}
	private root(x: string): string {
		let y = x;
		while (this.line.get(y) !== y) y = this.line.get(y) as string;
		return y;
	}
	/** What a line is made of: its letters, and the line of a built-in deck they were typed on. */
	private nodes(l: string): string[] {
		const bare = (x: string) => [...x].filter((c) => !isLetter(c) && !/\s/.test(c)).join('');
		const rest = bare(l);
		if (!rest) return lettersOf(l);
		return [`line ${this.own.split('\n').find((x) => bare(x).includes(rest)) ?? rest}`, ...lettersOf(l)];
	}
	shown(text: string): void {
		for (const l of text.split('\n')) {
			const nodes = this.nodes(l);
			for (const x of nodes) {
				if (!this.line.has(x)) this.line.set(x, x);
				this.line.set(this.root(x), this.root(nodes[0]));
			}
		}
	}
	edit(e: Ed, was: string, text: string, undo = false): void {
		const [a, b, mine] = [new Set(lettersOf(was)), new Set(lettersOf(text)), this.of(e)];
		for (const c of b) {
			if (a.has(c)) continue;
			if (undo) this.undone.add(c);
			else if (this.fate.has(c) || [...this.unsaved.values()].some((x) => x !== mine && x.put.has(c))) this.twice.add(c);
			mine.cut.delete(c);
			mine.put.add(c);
		}
		for (const c of a) {
			if (b.has(c)) continue;
			mine.put.delete(c);
			mine.cut.add(c);
		}
		this.shown(text);
	}
	private of(e: Ed) {
		const mine = this.unsaved.get(e) ?? { put: new Set<string>(), cut: new Set<string>() };
		this.unsaved.set(e, mine);
		return mine;
	}
	enter(before: string, after: string): void {
		for (const x of lettersOf(before)) for (const y of lettersOf(after)) this.parted.add(x + y);
	}
	join(): void {
		this.joined = true;
	}
	saved(e: Ed): void {
		const { put, cut } = this.of(e);
		for (const c of put) {
			this.deletedBy.get(c)?.delete(e.n);
			this.fate.set(c, this.deletedBy.get(c)?.size ? 'maybe' : 'in');
		}
		for (const c of cut) {
			this.fate.set(c, 'out');
			this.deletedBy.set(c, (this.deletedBy.get(c) ?? new Set()).add(e.n));
		}
		this.unsaved.delete(e);
	}
	closed(e: Ed): void {
		const { put, cut } = this.of(e);
		for (const c of [...put, ...cut]) this.fate.set(c, 'maybe');
	}
	/** What is wrong with `deck`, as text; empty when nothing is. */
	wrong(deck: string): string {
		const at = new Map<string, number[]>();
		for (const [i, l] of deck.split('\n').entries()) for (const c of lettersOf(l)) at.set(c, [...(at.get(c) ?? []), i]);
		const times = (c: string) => at.get(c)?.length ?? 0;
		const letters = [...this.fate];
		const found = {
			lost: letters.filter(([c, f]) => f === 'in' && !times(c)).map(([c]) => c),
			doubled: letters.filter(([c]) => times(c) > 1).map(([c]) => c),
			back: letters.filter(([c, f]) => f === 'out' && times(c) && !this.undone.has(c) && !this.twice.has(c)).map(([c]) => c),
			split: this.pairs.filter((p) => !this.parted.has(p) && times(p[0]) === 1 && times(p[1]) === 1 && at.get(p[0])?.[0] !== at.get(p[1])?.[0]),
			joined: this.joined ? [] : deck.split('\n').filter((l) => new Set(this.nodes(l).map((x) => this.root(x))).size > 1),
		};
		return Object.entries(found).flatMap(([k, v]) => (v.length ? [`${k} ${v.join(' ')}`] : [])).join(', ');
	}
}
const pack = async () => new Blob(['z']);
/** What waits in the browser was typed eight days ago. */
function aWeekGoesBy(): void {
	const old = Date.now() - 8 * 24 * 3600e3;
	for (const k of waitingKeys()) mem.set(k, (mem.get(k) as string).replace(/^1 \d+ /, `1 ${old} `).replace(/"at":\d+/, `"at":${old}`));
}
/** One run on a deck of this kind: people in one to three tabs, who do things at random. */
class RandomRun {
	private readonly r: () => number;
	private readonly typed = new Typed();
	private readonly text: string;
	private readonly undo = new Map<Ed, [string, string][]>();
	/** Tabs whose save had no room: it goes again with the next edit. */
	private readonly refused = new Set<Ed>();
	private deck: string;
	private tabs = 0;
	/** `more`: also the same edit in two tabs, a word written again, another deck for a while, and a week that goes by. The seeds
	 *  found before those keep to what they did. */
	constructor(
		private readonly kind: string,
		seed: number,
		private readonly more = true,
	) {
		this.r = random(seed);
		const waits = random(seed + 0.5);
		importTurns = () => Math.floor(waits() * 60);
		const w = (n: number) => this.typed.word(n);
		this.text = kind === 'blank' || kind === 'built-in' ? '' : `# ${w(4)}\n\n${w(5)}\n- ${w(4)}\n- ${w(4)}\n\n---\n\n## ${w(3)}\n\n${w(4)}${this.r() < 0.5 ? '\n' : ''}`;
		this.typed.start(this.text);
		this.deck = kind === 'built-in' ? 'welcome' : ID;
	}
	private pick(n: number): number {
		return Math.floor(this.r() * n);
	}
	private async open(): Promise<void> {
		const e = await openEd(String(++this.tabs), this.deck, this.deck);
		const { kind, text } = this;
		if (this.tabs === 1 && (kind === 'blank' || kind === 'made')) {
			await e.store.decksReady();
			await e.store.deckVaultSettled();
			this.deck = e.go((kind === 'made' ? e.store.createDeck('Made', text) : e.store.createDeck(undefined, undefined, { blank: true })).id);
		}
		if (this.r() < 0.75) e.attach();
	}
	private edit(e: Ed, next: string, back = false): void {
		const was = e.src();
		if (next === was) return;
		this.typed.edit(e, was, next, back);
		if (!back) this.undo.set(e, [...(this.undo.get(e) ?? []), [was, next]]);
		e.put(next);
	}
	private save(e: Ed): void {
		this.typed.saved(e);
		e.save();
	}
	private async close(e: Ed): Promise<void> {
		this.typed.closed(e);
		await e.close();
		eds = eds.filter((x) => x !== e);
	}
	/** Its save stops midway, or has no room, for a while or until it closes. */
	private async stop(e: Ed): Promise<void> {
		const how = (['wait', 'fail', /base-/, /pending/, /head\.json$/, /\.md$/] as Stall[])[this.pick(6)];
		const go = e.stall(how);
		if (how === 'fail') this.refused.add(e);
		const src = e.src();
		const at = src.search(/[\u4e00-\u9fff]|$(?![\s\S])/);
		this.edit(e, src.slice(0, at) + this.typed.word(2) + src.slice(at));
		this.save(e);
		await tick(this.pick(200));
		if (this.r() < 0.6) await this.close(e);
		else go();
	}
	/** The person changes the deck in `e`. */
	private change(e: Ed): void {
		const [q, src] = [this.r(), e.src()];
		const from = this.kind === 'built-in' ? src.length - Math.min(src.length, 160) : 0; // on a built-in deck, near its end
		const at = from + this.pick(src.length + 1 - from);
		const letters = [...src].flatMap((c, i) => (isLetter(c) ? [i] : []));
		const ways: [number, (e: Ed, src: string, at: number, from: number) => void][] = [
			[0.45, this.types],
			[0.57, this.enters],
			[0.62, this.deletesALine],
			[0.78, this.deletesLetters],
			[0.84, this.joinsLines],
			[0.92, this.pastesLines],
			[1, this.undoes],
		];
		const [n, way] = ways.find(([share]) => q < share || !letters.length) ?? ways[6];
		way.call(this, e, src, n > 0.45 && n < 0.84 ? letters[this.pick(letters.length)] : at, from);
	}
	private types(e: Ed, src: string, at: number): void {
		if (this.more && this.r() < 0.2) this.writesAgain(e, src);
		else this.edit(e, src.slice(0, at) + this.typed.word(1 + this.pick(5)) + src.slice(at));
	}
	private writesAgain(e: Ed, src: string): void {
		const words = [...src.matchAll(/[\u4e00-\u9fff]{2,}/g)];
		const w = words[this.pick(words.length)];
		if (w) this.edit(e, src.slice(0, w.index) + this.typed.word(2) + src.slice(w.index + w[0].length));
	}
	/** One change comes to two tabs that show the same, as in one live session: at once, or a little apart. */
	private async inBoth(e: Ed): Promise<void> {
		const src = e.src();
		const other = eds.find((x) => x !== e && x.src() === src && !x.store.textAwaited(this.deck));
		if (!other) return;
		this.change(e);
		for (let more = this.pick(3); more; more--) this.change(e);
		this.edit(other, e.src());
		this.save(e);
		await tick(this.pick(12));
		this.save(other);
		if (this.r() < 0.3) await this.close(other);
	}
	/** Another deck for a while, and back. */
	private async leaves(e: Ed): Promise<void> {
		this.save(e);
		e.go(LATER);
		await tick(this.pick(200));
		e.go(this.deck);
	}
	private enters(e: Ed, src: string, i: number): void {
		this.typed.enter(src.slice(src.lastIndexOf('\n', i - 1) + 1, i), src.slice(i).split('\n')[0]);
		this.edit(e, `${src.slice(0, i)}\n${src.slice(i)}`);
	}
	/** Or the whole slide. Only what they typed: words of the deck are not counted. */
	private deletesALine(e: Ed, src: string, i: number): void {
		const slide = this.r() < 0.3;
		const a = slide ? src.lastIndexOf('\n---\n', i) + 1 : src.lastIndexOf('\n', i - 1) + 1;
		const end = src.indexOf(slide ? '\n---\n' : '\n', i);
		const b = end < 0 ? src.length : end + 1;
		if (/^[\u4e00-\u9fff\s#-]*$/.test(src.slice(a, b))) this.edit(e, src.slice(0, a) + src.slice(b));
	}
	private deletesLetters(e: Ed, src: string, i: number): void {
		const n = /^[\u4e00-\u9fff]{0,4}/.exec(src.slice(i))?.[0].length ?? 0;
		this.edit(e, src.slice(0, i) + src.slice(i + n));
	}
	private joinsLines(e: Ed, src: string): void {
		const breaks = [...src.matchAll(/(?<=[\u4e00-\u9fff])\n(?=[\u4e00-\u9fff])/g)].map((m) => m.index);
		if (!breaks.length) return;
		this.typed.join();
		const i = breaks[this.pick(breaks.length)];
		this.edit(e, src.slice(0, i) + src.slice(i + 1));
	}
	private pastesLines(e: Ed, src: string, at: number, from: number): void {
		const start = src.lastIndexOf('\n', Math.max(0, at - 1)) + 1;
		if (start >= from) this.edit(e, `${src.slice(0, start)}- ${this.typed.word(3)}\n- ${this.typed.word(3)}\n${src.slice(start)}`);
	}
	private undoes(e: Ed, src: string): void {
		const last = this.undo.get(e)?.at(-1);
		if (last?.[1] !== src) return;
		this.undo.get(e)?.pop();
		this.edit(e, last[0], true);
	}
	/** What happens next, in a tab whose deck is there. */
	private async act(e: Ed): Promise<void> {
		const k = this.r();
		if (k < 0.66) {
			this.change(e);
			if (this.r() < 0.4) await tick(this.pick(60));
			if (this.r() < 0.85) this.save(e);
		} else if (k < 0.74) e.attach();
		else if (k < 0.8) {
			if (this.r() < 0.8) this.save(e);
			await this.close(e);
		} else if (k < 0.9) await this.stop(e);
		else if (!this.more) return;
		else if (k < 0.92) aWeekGoesBy();
		else if (k < 0.94) await this.leaves(e);
		else await this.inBoth(e);
	}
	private async start(): Promise<void> {
		if (this.more) await laterDeck();
		if (this.kind === 'not moved') await inItsKey(this.text);
		if (this.kind === 'saved') {
			const e = await openEd('0');
			await idle(e);
			saveOn(e, ID, this.text);
			await idle(e);
			await e.close();
			eds = [];
		}
		await this.open();
		if (this.kind === 'built-in') this.typed.start((this.typed.own = eds[0].src()));
		if (this.r() < 0.6) await this.open();
	}
	/** Every tab saves all it has, and hears the others. */
	private async end(): Promise<void> {
		for (const e of eds) {
			this.typed.saved(e);
			e.attach();
			if (!this.refused.has(e)) continue;
			this.edit(e, `${this.typed.letters(1)}${e.src()}`);
			this.save(e);
		}
		for (const e of eds) await e.store.decksReady();
		await eds[0]?.moveDecksIntoVault({ pack }).catch(() => {});
		for (let i = 0; i < 2; i++) {
			await settle();
			await tick(200);
			await settle();
		}
	}
	/** Twenty things done, everything saved, and the deck opened again: what went wrong. */
	async run(): Promise<string> {
		await this.start();
		for (let s = 0; s < 20; s++) {
			if (!eds.length || (eds.length < 3 && this.r() < 0.15)) await this.open();
			const e = eds[this.pick(eds.length)];
			if (e.store.textAwaited(this.deck)) {
				await tick(this.pick(60));
				continue;
			}
			await this.act(e);
			if (this.r() < 0.15 && eds.length) void eds[this.pick(eds.length)].moveDecksIntoVault({ pack }).catch(() => {});
			await tick(this.pick(60));
			for (const x of eds) this.typed.shown(x.src());
		}
		await this.end();
		const screens = new Set(eds.map((e) => e.src()));
		for (const e of eds) await e.close();
		const last = await openEd('last', this.deck);
		await idle(last);
		await tick(400);
		await last.store.deckVaultSettled();
		const now = last.store.loadSource(this.deck) ?? this.typed.own;
		await last.close();
		eds = [];
		return [this.typed.wrong(now), screens.size > 1 ? 'the tabs differ' : ''].filter(Boolean).join(', ');
	}
}
it.each(['saved', 'not moved', 'blank', 'made', 'built-in'])('letters typed at random, %s deck: each one is there once, and the deleted ones are not', async (kind) => {
	const bad: string[] = [];
	for (const seed of seeds(20, FOUND.letters)) {
		vi.spyOn(Math, 'random').mockImplementation(random(seed * 7 + 3)); // a page's id orders what two typed at one place
		await freshDeck();
		const wrong = await new RandomRun(kind, seed, !FOUND.letters.includes(seed)).run();
		if (wrong) bad.push(`${seed}: ${wrong}`);
	}
	expect(bad).toEqual([]);
}, 7_200_000);

// ── Decks that the version before saved: this one opens them as they were ──
// `__fixtures__/decks-before-letters.json` has sixteen of them, with all that version left in the browser. The long run makes
// its own with an older checkout, and also opens each deck there again after it was typed on here:
// OLD_DOCS=<checkout>/docs SEEDS=300 npx vitest run src/components/studio/two-tabs-start.test.ts -t 'version before'
// With RECORD=1 as well, it writes the fixture again.
const BEFORE = path.join(HERE, '__fixtures__/decks-before-letters.json');
const KINDS = ['made', 'blank', 'not moved', 'built-in'];
/** Where its last save stopped. */
const ENDS: Record<string, Stall | null> = { clean: null, 'before all': 'wait', 'before pending': /pending/, 'before deck.md': /\.md$/ };
type Left = { name: string; deck: string; screen: string; storage: [string, string][]; files: [string, string][]; index: Parameters<typeof memoryIndex>[0] };
const leave = (name: string, deck: string, screen: string): Left => ({
	name,
	deck,
	screen,
	storage: [...mem],
	files: [...shared.blobs.raw].map(([sha, bytes]) => [sha, Buffer.from(bytes).toString('base64')]),
	index: { records: [...shared.index.records.values()], log: [...shared.index.log], meta: Object.fromEntries(shared.index.meta), seq: shared.index.seq },
});
async function comeBackTo(left: Left): Promise<void> {
	await freshDeck();
	mem.clear();
	for (const [k, v] of left.storage) mem.set(k, v);
	shared = { blobs: memoryBlobs(), index: memoryIndex(structuredClone(left.index)), locks: memoryLocks() };
	for (const [sha, b] of left.files) shared.blobs.raw.set(sha, new Uint8Array(Buffer.from(b, 'base64')));
}
const wholeLetters = (text: string) => !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(text);
/** A person types a word, a line, or takes some letters out. `w`: words so far. */
function changeText(e: Ed, r: () => number, w: { n: number }): void {
	const text = e.src();
	const at = Math.floor(r() * (text.length + 1));
	const k = r();
	const add = k < 0.6 ? `w${++w.n}é` : k < 0.8 ? `\nl${++w.n}\n` : '';
	const next = text.slice(0, at) + add + text.slice(add ? at : at + 1 + Math.floor(r() * 6));
	e.put(wholeLetters(next) ? next : `${text}\nq${++w.n}`);
}
const DECK = '---\npalette: cuoio\n---\n# Größe 👩‍👩‍👧 "x"\n\n- one\n- two  \n\n---\n\n## Two\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a = 1;\n```\n\nend';
/** What the older version leaves of a deck typed in at random, with its last save stopped at `end`. */
async function savedBefore(kind: string, end: string, seed: number): Promise<Left> {
	vi.spyOn(Math, 'random').mockImplementation(random(seed * 7 + 3));
	const [r, w] = [random(seed), { n: 0 }];
	await freshDeck();
	if (kind === 'not moved') await inItsKey(DECK);
	version = 'before';
	const deck = kind === 'built-in' ? 'welcome' : ID;
	const e = await openEd('1', deck, deck);
	await idle(e);
	const id = kind === 'made' ? e.go(e.store.createDeck('Made', DECK).id) : kind === 'blank' ? e.go(e.store.createDeck(undefined, undefined, { blank: true }).id) : deck;
	e.attach();
	for (let i = 0; i < 1 + Math.floor(r() * 6); i++) {
		changeText(e, r, w);
		e.save();
		if (r() < 0.6) await tick(Math.floor(r() * 80));
	}
	await idle(e);
	if (ENDS[end]) {
		e.stall(ENDS[end]);
		changeText(e, r, w);
		e.save();
		await tick(Math.floor(r() * 200));
	}
	const screen = e.src();
	await e.close();
	eds = [];
	version = 'now';
	return leave(`${kind}, ${end}, ${seed}`, id, screen);
}
/** The deck as a page of `by` opens it, and what it is after `then`. */
async function openedBy(by: typeof version, deck: string, then?: (e: Ed) => Promise<void>): Promise<string> {
	version = by;
	const e = await openEd(by, deck, deck);
	e.attach();
	if (mem.has(`feybon-studio-src-${deck}`)) await e.moveDecksIntoVault({ pack }).catch(() => {});
	await idle(e);
	await tick(500);
	await idle(e);
	const text = e.store.loadSource(deck) ?? e.src();
	await then?.(e);
	const last = then ? e.src() : text;
	await e.close();
	eds = [];
	version = 'now';
	return last;
}
it('a deck the version before saved, or stopped while saving: it opens with every letter that was on the screen', async () => {
	const saved = JSON.parse(await readFile(BEFORE, 'utf8')) as Left[];
	expect(saved).toHaveLength(KINDS.length * Object.keys(ENDS).length);
	for (const left of saved) {
		await comeBackTo(left);
		expect(await openedBy('now', left.deck), left.name).toBe(left.screen);
	}
});
if (process.env.OLD_DOCS)
	it('the version before and this one, on one deck in turn', async () => {
		const lost = { both: 0, onlyBefore: 0, onlyNow: 0 };
		const [bad, record]: [string[], Left[]] = [[], []];
		const words = (t: string): string[] => t.match(/[wlq]\d+/g) ?? [];
		for (const kind of KINDS) for (const end of Object.keys(ENDS)) {
			let kept = false;
			for (const seed of seeds(5)) {
				const left = await savedBefore(kind, end, seed);
				await comeBackTo(left);
				const before = await openedBy('before', left.deck);
				await comeBackTo(left);
				const r = random(seed + 0.25);
				let shown = '';
				const now = await openedBy('now', left.deck, async (e) => {
					shown = e.src();
					for (let i = 0; i < 4; i++) {
						changeText(e, r, { n: 100 + i });
						e.save();
						await tick(Math.floor(r() * 80));
					}
					await idle(e);
				});
				const less = (t: string) => words(left.screen).some((w) => !words(t).includes(w));
				if (less(before) && less(shown)) lost.both++;
				else if (less(before)) lost.onlyBefore++;
				else if (less(shown)) lost.onlyNow++;
				if (end === 'clean' && shown !== before && shown !== left.screen) bad.push(`${left.name}: opens as another text`);
				if ((await openedBy('before', left.deck)) !== now) bad.push(`${left.name}: going back shows another text`);
				if ((await openedBy('now', left.deck)) !== now) bad.push(`${left.name}: coming here again shows another text`);
				if (!kept && shown === left.screen && words(shown).length) {
					kept = true;
					record.push(left);
				}
			}
		}
		if (process.env.RECORD) await writeFile(BEFORE, `[\n${record.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`); // flaky-ok: writes the fixture, only with RECORD=1
		console.log('decks whose last save was cut off, that lack a word:', JSON.stringify(lost));
		expect(bad).toEqual([]);
	}, 7_200_000);
