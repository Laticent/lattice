/**
 * DECK SEARCH — find a deck by what is in it, across every deck the Studio keeps (S3 of the search-engine plan,
 * #4118; the library pick and its numbers: engineering/decisions/2026-12-12-search-library-bakeoff.md).
 *
 * The Studio's second MiniSearch instance (the first is the slide picker's spelling pass, `component-search.ts`).
 * Each deck is one document with three fields, weighted as the bake-off measured them: its title (3), its headings
 * (2) and the rest of its words (1). Storage-free: `deck-search-host.ts` saves and restores the index in a worker,
 * and the Studio's ⌘K asks it through `deck-search-client.ts`.
 *
 * The index is kept current one deck at a time. Each deck carries a stamp of its text; a deck whose stamp moved is
 * replaced, a new one added, a gone one discarded, so a vault of 5,000 decks never rebuilds after its first open.
 * Measured with `node tools/search-bakeoff/studio-decks.mjs`.
 */
import MiniSearch, { type Options, type SearchResult } from 'minisearch';
import { type DeckHit, type DeckInput, type DeckSearchDoc, deckSearchDoc, deckStamp, MIN_QUERY, type StampedDeck } from './deck-search-text';

/** Bumped when the fields, the extraction or the tokenizing change, so a saved index from an older build is rebuilt. */
export const DECK_SEARCH_VERSION = 1;

/** One edit, two from eight letters: the slide picker's budget. On the deck set's held-out split it ties
 *  `fuzzy: 0.2` and a 2-edit budget from six letters, and the 2-edit budget costs 5 points on as-you-type queries. */
const fuzzy = (term: string) => (term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0);

/** A word is a prefix from three letters. "reinsurance r" expanded its last letter to every word in the vault that
 *  starts with r: 46–89 ms a keystroke at 5,030 decks, unthrottled, against 1–2 ms with this floor. */
const prefix = (term: string) => term.length >= 3;

export const DECK_SEARCH_OPTIONS: Options<DeckSearchDoc> = {
	fields: ['title', 'headings', 'body'],
	idField: 'id',
	searchOptions: {
		boost: { title: 3, headings: 2, body: 1 },
		prefix,
		fuzzy,
		// A one-letter word ("a", "x") matches nearly every deck and ranks none: dropped from the query.
		processTerm: (term: string) => (term.length < 2 ? null : term.toLowerCase()),
	},
};

export type DeckIndex = {
	ms: MiniSearch<DeckSearchDoc>;
	/** The stamp of each deck the index holds, by id. */
	stamps: Map<string, string>;
};

export type SavedDeckIndex = { version: number; json: string; stamps: [string, string][] };

export function emptyDeckIndex(): DeckIndex {
	return { ms: new MiniSearch<DeckSearchDoc>(DECK_SEARCH_OPTIONS), stamps: new Map() };
}

/**
 * A saved index back in memory. Null when it is from another version or does not parse: the caller rebuilds.
 * `loadJSON`, not `loadJSONAsync`: this runs in the worker, where yielding buys nothing, and the async form took
 * 1.4 s against 0.4–0.5 s at 5,030 decks in Chromium (3.3–3.9 s against 1.5–2.1 s at 4x throttle). A plain object
 * kept in IndexedDB instead of a string was slower again: reading it back cost more than the parse it saved.
 */
export async function restoreDeckIndex(saved: SavedDeckIndex | null | undefined): Promise<DeckIndex | null> {
	if (!saved || saved.version !== DECK_SEARCH_VERSION || typeof saved.json !== 'string' || !Array.isArray(saved.stamps)) return null;
	try {
		const ms = MiniSearch.loadJSON<DeckSearchDoc>(saved.json, DECK_SEARCH_OPTIONS);
		return { ms, stamps: new Map(saved.stamps) };
	} catch {
		return null;
	}
}

export function saveableDeckIndex(index: DeckIndex): SavedDeckIndex {
	return { version: DECK_SEARCH_VERSION, json: JSON.stringify(index.ms), stamps: [...index.stamps] };
}

/**
 * Keep the decks named in `keep`, discard the rest, and add or replace each deck in `put` whose stamp moved.
 * Returns how many documents changed, so the caller saves only when one did. New decks go through `addAllAsync`,
 * which yields between chunks.
 */
export async function applyDeckSync(index: DeckIndex, keep: Iterable<string>, put: readonly StampedDeck[]): Promise<number> {
	const kept = new Set(keep);
	for (const d of put) kept.add(d.id);
	let moved = 0;
	for (const id of [...index.stamps.keys()]) {
		if (kept.has(id)) continue;
		if (index.ms.has(id)) index.ms.discard(id);
		index.stamps.delete(id);
		moved++;
	}
	const fresh = new Map<string, StampedDeck>();
	for (const d of put) {
		if (index.stamps.get(d.id) === d.stamp) continue;
		if (index.ms.has(d.id)) {
			index.ms.replace(deckSearchDoc(d));
			index.stamps.set(d.id, d.stamp);
			moved++;
		} else fresh.set(d.id, d);
	}
	if (fresh.size) {
		await index.ms.addAllAsync([...fresh.values()].map(deckSearchDoc), { chunkSize: 50 });
		for (const d of fresh.values()) index.stamps.set(d.id, d.stamp);
		moved += fresh.size;
	}
	return moved;
}

/** `applyDeckSync` over a whole deck list, stamping each: what tests and the bake-off script use. */
export function reconcileDeckIndex(index: DeckIndex, decks: readonly DeckInput[]): Promise<number> {
	return applyDeckSync(
		index,
		decks.map((d) => d.id),
		decks.map((d) => ({ ...d, stamp: deckStamp(d.title, d.text) })),
	);
}

/** Every deck that matches `query`, best first. Empty below `MIN_QUERY` letters. */
export function searchDecks(index: DeckIndex, query: string, limit = 20): DeckHit[] {
	const q = query.trim();
	if (q.length < MIN_QUERY) return [];
	return index.ms
		.search(q)
		.slice(0, limit)
		.map((r: SearchResult) => ({ id: String(r.id), score: r.score, terms: r.terms }));
}
