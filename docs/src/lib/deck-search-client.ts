/**
 * The page's side of deck search. It keeps a mirror of the stamps the index holds, so a sync sends only the decks
 * whose text moved, and remembers each deck's stamp by its text, so a sync with nothing changed hashes nothing.
 * The index itself lives in a worker (`deck-search-host.ts`); where there is no Worker, the same host runs here.
 * MiniSearch never loads into the page's own bundle.
 */
import type { DeckSearchReply, DeckSearchRequest } from './deck-search-host';
import { type DeckHit, type DeckInput, deckStamp, MIN_QUERY, type StampedDeck } from './deck-search-text';

/** Re-exported so the Studio draws a hit's line from this lazy chunk, not its own bundle. */
export { matchLine } from './deck-search-text';

export type DeckSearchPort = { post(msg: DeckSearchRequest): void; onReply(fn: (r: DeckSearchReply) => void): void; close(): void };

export type DeckSearchClient = {
	/** Bring the index in line with `decks`. Cheap when nothing changed; safe to call on every ⌘K open. */
	sync(decks: readonly DeckInput[]): void;
	/** The decks whose content matches `q`, best first; empty below two letters or if the index failed. */
	search(q: string, limit?: number): Promise<DeckHit[]>;
	close(): void;
};

export function createDeckSearchClient(makePort: () => DeckSearchPort): DeckSearchClient {
	let port: DeckSearchPort | null = null;
	let mirror: Map<string, string> | null = null;
	let waitingDecks: readonly DeckInput[] | null = null;
	// Searches wait for `opened`, so one asked before it never runs ahead of the first sync.
	let opened: () => void = () => {};
	let ready: Promise<void> = Promise.resolve();
	const known = new Map<string, { title: string; text: string; stamp: string }>();
	const waiting = new Map<number, (hits: DeckHit[]) => void>();
	let seq = 0;

	const stampOf = (d: DeckInput) => {
		const k = known.get(d.id);
		if (k && k.text === d.text && k.title === d.title) return k.stamp;
		const stamp = deckStamp(d.title, d.text);
		known.set(d.id, { title: d.title, text: d.text, stamp });
		return stamp;
	};

	// Stamping hashes each deck's text the first time it is seen: about 300 ms for 5,030 decks on a 4x-throttled CPU.
	// It runs in slices with a yield between, so the first ⌘K open never holds the page that long. A later sync finds
	// each unchanged text by identity and hashes nothing. Syncs run one after another.
	let sending: Promise<void> = Promise.resolve();
	const SLICE = 250;
	const yieldToPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
	const send = (decks: readonly DeckInput[], m: Map<string, string>, p: DeckSearchPort) => {
		const run = sending.then(async () => {
			const keep: string[] = [];
			const put: StampedDeck[] = [];
			for (let i = 0; i < decks.length; i++) {
				if (i && i % SLICE === 0) await yieldToPage();
				const d = decks[i] as DeckInput;
				const stamp = stampOf(d);
				keep.push(d.id);
				if (m.get(d.id) !== stamp) {
					put.push({ id: d.id, title: d.title, text: d.text, stamp });
					m.set(d.id, stamp);
				}
			}
			const live = new Set(keep);
			let gone = 0;
			for (const id of [...m.keys()]) {
				if (live.has(id)) continue;
				m.delete(id);
				known.delete(id);
				gone++;
			}
			if ((put.length || gone) && port === p) p.post({ type: 'sync', keep, put });
		});
		sending = run.catch(() => {});
		return sending;
	};

	const start = (): DeckSearchPort => {
		if (port) return port;
		const p = makePort();
		port = p;
		ready = new Promise((resolve) => {
			opened = resolve;
		});
		p.onReply((r) => {
			if (r.type === 'opened') {
				mirror = new Map(r.stamps);
				const decks = waitingDecks;
				waitingDecks = null;
				if (decks) send(decks, mirror, p);
				opened();
			} else if (r.type === 'hits') {
				waiting.get(r.seq)?.(r.hits);
				waiting.delete(r.seq);
			}
		});
		p.post({ type: 'open' });
		return p;
	};

	return {
		sync(decks) {
			const p = start();
			if (mirror) send(decks, mirror, p);
			else waitingDecks = decks;
		},
		search(q, limit) {
			if (q.trim().length < MIN_QUERY) return Promise.resolve([]);
			const p = start();
			const n = ++seq;
			return new Promise((resolve) => {
				waiting.set(n, resolve);
				void ready
					.then(() => sending)
					.then(() => {
						if (port === p) p.post({ type: 'search', seq: n, q, limit });
						else resolve([]);
					});
			});
		},
		close() {
			port?.close();
			port = null;
			mirror = null;
			for (const resolve of waiting.values()) resolve([]);
			waiting.clear();
		},
	};
}

/** The worker port, or the host on this thread where there is no Worker. A worker that fails to load (a stale tab
 *  after a deploy) answers every search with nothing, so ⌘K falls back to matching deck titles. Exported for tests. */
export function defaultDeckSearchPort(): DeckSearchPort {
	let fns: ((r: DeckSearchReply) => void)[] = [];
	const reply = (r: DeckSearchReply) => {
		for (const fn of fns) fn(r);
	};
	if (typeof Worker === 'undefined') {
		const host = import('./deck-search-host').then((m) => m.createDeckSearchHost(typeof indexedDB === 'undefined' ? { load: async () => null, save: async () => {} } : m.idbDeckSearchStore()));
		return {
			post: (msg) => void host.then((h) => h.handle(msg)).then(reply, () => {}),
			onReply: (fn) => void fns.push(fn),
			close: () => {
				fns = [];
			},
		};
	}
	const worker = new Worker(new URL('./deck-search.worker.ts', import.meta.url), { type: 'module', name: 'lattice-deck-search' });
	const asked = new Set<number>();
	let dead = false;
	worker.onmessage = (e: MessageEvent<DeckSearchReply>) => {
		if (e.data.type === 'hits') asked.delete(e.data.seq);
		reply(e.data);
	};
	// A worker that dies (its chunk 404s in a stale tab) answers what is waiting: `opened` with nothing, so searches stop
	// waiting for it, and every asked search with no hits.
	worker.onerror = () => {
		if (dead) return;
		dead = true;
		reply({ type: 'opened', stamps: [], restored: false });
		for (const seq of asked) reply({ type: 'hits', seq, hits: [] });
		asked.clear();
	};
	return {
		post: (msg) => {
			if (dead) {
				if (msg.type === 'search') queueMicrotask(() => reply({ type: 'hits', seq: msg.seq, hits: [] }));
				if (msg.type === 'open') queueMicrotask(() => reply({ type: 'opened', stamps: [], restored: false }));
				return;
			}
			if (msg.type === 'search') asked.add(msg.seq);
			worker.postMessage(msg);
		},
		onReply: (fn) => void fns.push(fn),
		close: () => {
			fns = [];
			worker.terminate();
		},
	};
}

/** Where the saved index lives (deck-search-host.ts `idbDeckSearchStore`). */
export const DECK_SEARCH_DB = 'lattice-deck-search';

let shared: DeckSearchClient | null = null;
let channel: BroadcastChannel | null = null;
const CLEARED = 'cleared';
/** The one deck search a tab runs. It ends itself when another tab erases the index, so a save it had pending
 *  cannot write every deck's words back after "Delete everything". */
export function studioDeckSearch(): DeckSearchClient {
	if (!channel && typeof BroadcastChannel !== 'undefined') {
		channel = new BroadcastChannel(DECK_SEARCH_DB);
		channel.onmessage = (e) => {
			if (e.data !== CLEARED) return;
			shared?.close();
			shared = null;
		};
	}
	shared ??= createDeckSearchClient(defaultDeckSearchPort);
	return shared;
}

/** Where the saved index lives (deck-search-host.ts `idbDeckSearchStore`). */


/**
 * Erase the saved deck index: it holds every word and title of every deck, so Privacy & Data's "Delete everything"
 * must reach it (governance.ts). Ends this tab's worker first, so it neither holds the database open nor saves the
 * index again; the next ⌘K opens a fresh one. Best-effort like the other erases: a delete another tab blocks resolves.
 */
export async function clearDeckSearchIndex(idb: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB): Promise<void> {
	shared?.close();
	shared = null;
	// Every other tab ends its worker first, so none writes the index back from memory.
	try {
		if (typeof BroadcastChannel !== 'undefined') {
			const tell = new BroadcastChannel(DECK_SEARCH_DB);
			tell.postMessage(CLEARED);
			tell.close();
		}
	} catch {
		// No channel: other tabs drop the index on their next sync instead.
	}
	if (!idb) return;
	await new Promise<void>((resolve) => {
		let req: IDBOpenDBRequest;
		try {
			req = idb.deleteDatabase(DECK_SEARCH_DB);
		} catch {
			resolve();
			return;
		}
		req.onsuccess = () => resolve();
		req.onerror = () => resolve();
		req.onblocked = () => resolve();
	});
}
