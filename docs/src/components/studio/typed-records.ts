// What a page has typed and the vault does not hold yet, one localStorage entry per page and deck (#4617). It is written in
// one go with each save, also in the event that hides the page, which may never run again. The entry holds only the page's
// Yjs updates since its last landed save, a few dozen bytes for a typed word, never the deck's text. Any page may take one
// in, any number of times: the same update applied twice changes nothing.

import { TYPED_PREFIX } from './deck-shelf-bridge';

/** The format's version: a page leaves an entry of a version it does not know alone. */
const VERSION = 1;
/** Firefox and WebKit show another tab's entry up to 1.5 s late, so what a page reads just after another one closed can
 *  lack its last words. An entry goes only this long after this page first saw its owner closed. */
export const SETTLE_MS = 10_000;

export type TypedRecord = { key: string; page: string; raw: string; at: number; update: Uint8Array };
export type TypedRecords = {
	/** Keep `update` as all this page has waiting for `deck`; null when nothing waits. False when the browser had no room. */
	keep(deck: string, update: Uint8Array | null): boolean;
	/** What other pages have waiting for `deck`. */
	others(deck: string): TypedRecord[];
	/** The decks other pages have something waiting for. */
	decks(): string[];
	/** `r` is in the vault: it goes, when its page is closed and it is still what was taken in. */
	taken(r: TypedRecord): Promise<void>;
	/** `deck` was deleted: every page's entry for it goes. A page that still holds text for it writes its own again. */
	clear(deck: string): void;
};

// One character per byte: base64 would make a pasted picture a third bigger.
const toText = (u: Uint8Array) => {
	let s = '';
	for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
	return s;
};
const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function parse(key: string, raw: string): TypedRecord | null {
	const cut = raw.indexOf('\n');
	const [v, at] = raw.slice(0, cut).split(' ').map(Number);
	const m = /^([a-z0-9]+)-/.exec(key.slice(TYPED_PREFIX.length));
	if (cut < 0 || v !== VERSION || !m) return null;
	return { key, page: m[1], raw, at, update: toBytes(raw.slice(cut + 1)) };
}

export type TypedRecordsDeps = {
	/** This page's name, held as a Web Lock for as long as the page lives. Lowercase letters and digits. */
	page: string;
	/** The pages open now. */
	pages: () => Promise<Set<string>>;
	storage?: Storage;
	/** Frees a cache when there is no room, so the entry can be tried again. */
	makeRoom?: () => void;
	now?: () => number;
};

export function typedRecords({ page, pages, storage = localStorage, makeRoom, now = Date.now }: TypedRecordsDeps): TypedRecords {
	const mine = `${TYPED_PREFIX}${page}-`;
	const closedAt = new Map<string, number>();
	const deckOf = (key: string) => key.slice(key.indexOf('-', TYPED_PREFIX.length) + 1);
	const keys = () => {
		const out: string[] = [];
		for (let i = 0; i < storage.length; i++) {
			const k = storage.key(i);
			if (k?.startsWith(TYPED_PREFIX) && !k.startsWith(mine)) out.push(k);
		}
		return out;
	};
	return {
		keep(deck, update) {
			if (!update) {
				storage.removeItem(mine + deck);
				return true;
			}
			const raw = `${VERSION} ${now()}\n${toText(update)}`;
			for (const again of [makeRoom, undefined]) {
				try {
					storage.setItem(mine + deck, raw);
					return true;
				} catch {
					again?.();
				}
			}
			return false;
		},
		others: (deck) =>
			keys()
				.filter((k) => deckOf(k) === deck)
				.flatMap((k) => parse(k, storage.getItem(k) ?? '') ?? []),
		clear(deck) {
			for (const k of [mine + deck, ...keys().filter((x) => deckOf(x) === deck)]) storage.removeItem(k);
		},
		decks: () => [...new Set(keys().map(deckOf))],
		async taken(r) {
			if ((await pages()).has(r.page)) return void closedAt.delete(r.page);
			const since = closedAt.get(r.page) ?? now();
			closedAt.set(r.page, since);
			if (now() - since < SETTLE_MS) return;
			if (storage.getItem(r.key) === r.raw) storage.removeItem(r.key);
		},
	};
}
