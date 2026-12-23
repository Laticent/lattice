import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyDeckSync, DECK_SEARCH_VERSION, emptyDeckIndex, reconcileDeckIndex, restoreDeckIndex, saveableDeckIndex, searchDecks } from './deck-search';
import { clearDeckSearchIndex, createDeckSearchClient, DECK_SEARCH_DB, type DeckSearchPort, defaultDeckSearchPort, studioDeckSearch } from './deck-search-client';
import { createDeckSearchHost, type DeckSearchReply, type DeckSearchStore, idbDeckSearchStore } from './deck-search-host';
import { deckSearchDoc, deckStamp, matchLine, plainWords } from './deck-search-text';

const REINSURANCE = `---
palette: cuoio
title: Q3 board pack
---

# Reinsurance renewal

Treaty terms for the January cycle.

---

## Catastrophe exposure

<!-- @note: say the number slowly -->
Florida wind drives most of the modeled loss.
`;
const BUDGET = '# FY27 budget\n\nHeadcount, travel and the hiring plan.\n';
const decks = () => [
	{ id: 'a', title: 'Q3 board pack', text: REINSURANCE },
	{ id: 'b', title: 'FY27 budget', text: BUDGET },
];

describe('deck search text', () => {
	it('drops front matter, comments and markup, and keeps headings apart', () => {
		const doc = deckSearchDoc(decks()[0]);
		expect(doc.title).toBe('Q3 board pack');
		expect(doc.headings).toBe('Reinsurance renewal · Catastrophe exposure');
		expect(doc.body).toContain('Florida wind');
		expect(doc.body).not.toMatch(/theme|cuoio|@note/);
		expect(plainWords('[the plan](https://x.test) and ![a](b.png) `code`')).toBe('the plan and code');
	});

	it('stamps change with the text and the title', () => {
		expect(deckStamp('t', 'abc')).toBe(deckStamp('t', 'abc'));
		expect(deckStamp('t', 'abc')).not.toBe(deckStamp('t', 'abd'));
		expect(deckStamp('t', 'abc')).not.toBe(deckStamp('u', 'abc'));
	});

	it('shows the heading, else the line, that holds a matched word', () => {
		expect(matchLine(REINSURANCE, ['catastrophe'])).toBe('Catastrophe exposure');
		expect(matchLine(REINSURANCE, ['florida'])).toBe('Florida wind drives most of the modeled loss.');
		expect(matchLine(REINSURANCE, ['slowly'])).toBeNull(); // only in a comment
		expect(matchLine(`# T\n\n${'word '.repeat(30)}needle ${'tail '.repeat(30)}`, ['needle'], 40)).toMatch(/^….*needle.*…$/);
	});
});

describe('deck index', () => {
	it('finds a deck by its body, a typo and a prefix, and not below two letters', async () => {
		const idx = emptyDeckIndex();
		expect(await reconcileDeckIndex(idx, decks())).toBe(2);
		expect(searchDecks(idx, 'florida wind')[0]?.id).toBe('a');
		expect(searchDecks(idx, 'reinsurnace')[0]?.id).toBe('a');
		expect(searchDecks(idx, 'headc')[0]?.id).toBe('b');
		expect(searchDecks(idx, 'h')).toEqual([]);
	});

	it('replaces an edited deck, adds a new one, discards a gone one, and skips the unchanged', async () => {
		const idx = emptyDeckIndex();
		await reconcileDeckIndex(idx, decks());
		expect(await reconcileDeckIndex(idx, decks())).toBe(0);
		const next = [{ id: 'a', title: 'Q3 board pack', text: REINSURANCE.replace('Florida', 'Texas') }, { id: 'c', title: 'Offsite', text: '# Offsite\n\nKayaks.' }];
		expect(await reconcileDeckIndex(idx, next)).toBe(3);
		expect(searchDecks(idx, 'florida').map((h) => h.id)).toEqual([]);
		expect(searchDecks(idx, 'texas')[0]?.id).toBe('a');
		expect(searchDecks(idx, 'kayaks')[0]?.id).toBe('c');
		expect(searchDecks(idx, 'headcount')).toEqual([]);
		expect([...idx.stamps.keys()].sort()).toEqual(['a', 'c']);
	});

	it('restores a saved index, and rebuilds one from another version', async () => {
		const idx = emptyDeckIndex();
		await reconcileDeckIndex(idx, decks());
		const saved = saveableDeckIndex(idx);
		const back = await restoreDeckIndex(saved);
		expect(back && searchDecks(back, 'florida')[0]?.id).toBe('a');
		expect(back && (await reconcileDeckIndex(back, decks()))).toBe(0);
		expect(await restoreDeckIndex({ ...saved, version: DECK_SEARCH_VERSION + 1 })).toBeNull();
		expect(await restoreDeckIndex({ ...saved, json: '{not json' })).toBeNull();
	});

	it('a deck named twice in one sync is indexed once', async () => {
		const idx = emptyDeckIndex();
		const d = { ...decks()[0], stamp: 's1' };
		expect(await applyDeckSync(idx, ['a'], [d, d])).toBe(1);
		expect(idx.ms.documentCount).toBe(1);
	});
});

describe('host and client', () => {
	const memoryStore = () => {
		let saved: Awaited<ReturnType<DeckSearchStore['load']>> = null;
		let saves = 0;
		return {
			store: {
				load: async () => saved,
				save: async (s) => {
					saved = s;
					saves++;
				},
			} satisfies DeckSearchStore,
			saves: () => saves,
		};
	};
	const portFor = (host: ReturnType<typeof createDeckSearchHost>, sent: string[] = []): DeckSearchPort => {
		const fns: ((r: DeckSearchReply) => void)[] = [];
		return {
			post: (m) => {
				sent.push(m.type === 'sync' ? `sync ${m.put.map((d) => d.id).join(',')} keep ${m.keep.join(',')}` : m.type);
				void host.handle(m).then((r) => {
					for (const f of fns) f(r);
				});
			},
			onReply: (f) => void fns.push(f),
			close: () => {},
		};
	};

	it('sends only the decks that moved, and a search sees the sync before it', async () => {
		const host = createDeckSearchHost(memoryStore().store, { saveAfterMs: 0 });
		const sent: string[] = [];
		const client = createDeckSearchClient(() => portFor(host, sent));
		client.sync(decks());
		expect((await client.search('florida'))[0]?.id).toBe('a');
		client.sync(decks());
		client.sync([decks()[1]]);
		expect(await client.search('florida')).toEqual([]);
		expect(sent).toEqual(['open', 'sync a,b keep a,b', 'search', 'sync  keep b', 'search']);
		expect(await client.search('f')).toEqual([]);
	});

	it('saves once after a burst of syncs, and a new host restores from it', async () => {
		const mem = memoryStore();
		const host = createDeckSearchHost(mem.store, { saveAfterMs: 50 });
		await host.handle({ type: 'open' });
		await host.handle({ type: 'sync', keep: ['a'], put: [{ ...decks()[0], stamp: 's1' }] });
		await host.handle({ type: 'sync', keep: ['a', 'b'], put: [{ ...decks()[1], stamp: 's2' }] });
		await host.flush();
		expect(mem.saves()).toBe(1);
		const next = createDeckSearchHost(mem.store);
		const opened = await next.handle({ type: 'open' });
		expect(opened).toMatchObject({ type: 'opened', restored: true });
		expect(opened.type === 'opened' && opened.stamps.sort()).toEqual([
			['a', 's1'],
			['b', 's2'],
		]);
		const hits = await next.handle({ type: 'search', seq: 1, q: 'headcount' });
		expect(hits.type === 'hits' && hits.hits[0]?.id).toBe('b');
	});

	it('keeps the saved index in IndexedDB, and a refused store starts empty', async () => {
		const store = idbDeckSearchStore(new IDBFactory());
		const host = createDeckSearchHost(store, { saveAfterMs: 0 });
		await host.handle({ type: 'sync', keep: [], put: [{ ...decks()[0], stamp: 's1' }] });
		await host.flush();
		expect((await store.load())?.stamps).toEqual([['a', 's1']]);
		const broken = createDeckSearchHost({ load: () => Promise.reject(new Error('refused')), save: async () => {} });
		expect(await broken.handle({ type: 'open' })).toEqual({ type: 'opened', stamps: [], restored: false });
	});
});

describe('erasing and failing', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('"Delete everything" erases the saved index, which holds every deck\'s words and titles', async () => {
		const idb = new IDBFactory();
		const store = idbDeckSearchStore(idb, DECK_SEARCH_DB);
		const host = createDeckSearchHost(store, { saveAfterMs: 0 });
		await host.handle({ type: 'sync', keep: [], put: [{ ...decks()[0], stamp: 's1' }] });
		await host.flush();
		expect((await store.load())?.json).toContain('florida');
		await clearDeckSearchIndex(idb);
		const names = (await idb.databases()).map((d) => d.name);
		expect(names).not.toContain(DECK_SEARCH_DB);
	});

	it('a worker that fails to load answers every search with nothing, instead of leaving it waiting', async () => {
		class DeadWorker {
			onmessage: ((e: MessageEvent) => void) | null = null;
			onerror: (() => void) | null = null;
			constructor() {
				setTimeout(() => this.onerror?.(), 0);
			}
			postMessage() {}
			terminate() {}
		}
		vi.stubGlobal('Worker', DeadWorker);
		const client = createDeckSearchClient(defaultDeckSearchPort);
		client.sync(decks());
		await expect(client.search('florida')).resolves.toEqual([]);
		await expect(client.search('kayaks')).resolves.toEqual([]);
	});

	it('erasing tells other tabs, so a tab\'s pending save cannot write the index back', async () => {
		const other = new BroadcastChannel(DECK_SEARCH_DB);
		const heard = new Promise<string>((resolve) => {
			other.onmessage = (e) => resolve(String(e.data));
		});
		studioDeckSearch();
		await clearDeckSearchIndex(new IDBFactory());
		expect(await heard).toBe('cleared');
		other.close();
	});

	it('a tab that hears another tab erase ends its own deck search, so its pending save dies with it', async () => {
		const mine = studioDeckSearch();
		const other = new BroadcastChannel(DECK_SEARCH_DB);
		other.postMessage('cleared');
		other.close();
		await vi.waitFor(() => expect(studioDeckSearch()).not.toBe(mine));
	});
});
