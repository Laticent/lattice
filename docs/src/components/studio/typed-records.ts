// What a page has typed and the vault does not hold yet, one localStorage entry per page and deck (#4617). It is written in
// one go with each save, also in the event that hides the page, which may never run again. The entry holds only the page's
// Yjs updates since its last landed save, a few dozen bytes for a typed word, never the deck's text. Any page may take one
// in, any number of times: the same update applied twice changes nothing.

import { TYPED_PREFIX } from './deck-shelf-bridge';
import { dropText, EARLY_PREFIX, type Early, type EarlyTyped, keepText, OLD, type Stores } from './typed-early';

/** The format's version: a page leaves an entry of a version it does not know alone. */
const VERSION = 1;
/** Firefox and WebKit show another tab's entry up to 1.5 s late, so what a page reads just after another one closed can
 *  lack its last words. An entry goes only this long after this page first saw its owner closed. */
export const SETTLE_MS = 10_000;
/** An entry that fits nowhere (its deck is gone, or has a new history) goes after this long, as the vault's Trash does. */
export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** `from`: the text the page's waiting edits started on, `sum`: its whole text with them in it, both as `sumOf` gives them. */
export type Waiting = { update: Uint8Array; from: string; sum: string };
/** Another page's entry: its updates, or what it typed before it had the doc (typed-early.ts), as steps. */
export type TypedRecord = { key: string; page: string; raw: string; at: number; from: string; sum: string } & ({ update: Uint8Array; steps?: undefined } | { update?: undefined; steps: Early[] });
export type TypedRecords = {
	/** Keep `w` as all this page has waiting for `deck`; null when nothing waits. False when the browser had no room. */
	keep(deck: string, w: Waiting | null): boolean;
	/** What other pages have waiting for `deck`. */
	others(deck: string): TypedRecord[];
	/** What closed pages have waiting for `deck`. An open page saves its own. */
	closed(deck: string): Promise<TypedRecord[]>;
	/** The decks other pages have something waiting for, or that the page `of` has. */
	decks(of?: string): string[];
	/** Those pages. */
	pages(): Set<string>;
	/** `r` is in the vault: it goes, when its page is closed and it is still what was taken in. */
	taken(r: TypedRecord): Promise<void>;
	/** `r`, of a closed page, does not fit: it goes once it is too old (`KEEP_MS`). */
	expire(r: TypedRecord): void;
	/** This page's edits that no doc has yet. */
	early: EarlyTyped;
	/** `deck` was deleted, and `saved` is what other pages had waiting for it: that goes, and this page's own. A page that still
	 *  holds text for it writes its own again. One whose last words show here only now keeps them. */
	clear(deck: string, saved: readonly TypedRecord[]): void;
};

// One character per byte: base64 would make a pasted picture a third bigger.
const toText = (u: Uint8Array) => {
	let s = '';
	for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
	return s;
};
const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

const nameOf = (key: string) => /^feybon-studio-(?:typed|early)-([a-z0-9]+)-(.+)$/.exec(key);
function parse(key: string, raw: string): TypedRecord | null {
	const page = nameOf(key)?.[1];
	if (!page) return null;
	if (key.startsWith(EARLY_PREFIX)) {
		try {
			const { v, at, sum, list } = JSON.parse(raw) as { v: number; at: number; sum: string; list: Early[] };
			return v === VERSION && Array.isArray(list) && list.length && list.every((e) => e?.on && e.runs?.length) ? { key, page, raw, at, from: list[0].from, sum, steps: list } : null;
		} catch {
			return null;
		}
	}
	const cut = raw.indexOf('\n');
	const [v, at, from = '', sum = ''] = raw.slice(0, cut).split(' ');
	if (cut < 0 || Number(v) !== VERSION) return null;
	return { key, page, raw, at: Number(at), from, sum, update: toBytes(raw.slice(cut + 1)) };
}

/** Whether a newer version wrote `raw`: that one reads it. */
const isNewer = (raw: string): boolean => Number(/^(?:\{"v":)?(\d{1,3})[ ,]/.exec(raw)?.[1] ?? 0) > VERSION;
/** An older version's copy: whole when it was made, and asked only once (deck-vault `fromOld`). */
const isOld = (r: TypedRecord) => !!r.steps && r.steps[0].runs[0]?.by === OLD;

export type TypedRecordsDeps = {
	/** This page's own, and its name, held as a Web Lock for as long as the page lives. */
	early: EarlyTyped;
	/** The pages open now. */
	pages: () => Promise<Set<string>>;
	local?: Storage;
	/** This tab's session storage: a page's entry goes there when `local` is full. */
	session?: Storage;
	/** A cache in `local` that may go to make room. */
	spare?: string;
	full?: Stores['full'];
	now?: () => number;
};

export function typedRecords({ early, pages, local = localStorage, session, spare, full, now = Date.now }: TypedRecordsDeps): TypedRecords {
	const { page } = early;
	const mine = `${TYPED_PREFIX}${page}-`;
	const stores: Stores = { local, session, spare };
	const closedAt = new Map<string, number>();
	const found = (deck?: string) => {
		const out = new Map<string, string>();
		for (const s of [local, session]) {
			// `session` last: an entry is in both when `local` had no room for its newest text.
			for (let i = 0; s && i < s.length; i++) {
				const k = s.key(i);
				const name = k && nameOf(k);
				if (name && name[1] !== page && (deck === undefined || name[2] === deck)) out.set(k, s.getItem(k) ?? '');
			}
		}
		return [...out];
	};
	const get = (key: string) => session?.getItem(key) ?? local.getItem(key);
	const others = (deck: string): TypedRecord[] => {
		const all = found(deck);
		const out = all.flatMap(([k, raw]) => parse(k, raw) ?? []);
		return out.length < all.length && all.some(([k, raw]) => !parse(k, raw) && !isNewer(raw)) && early.rescue(deck) ? others(deck) : out;
	};
	const drop = (key: string): void => dropText(stores, key);
	const settled = (what: string) => {
		const since = closedAt.get(what) ?? now();
		closedAt.set(what, since);
		return now() - since >= SETTLE_MS;
	};
	return {
		early,
		others,
		async closed(deck) {
			const all = others(deck);
			if (!all.length) return all;
			const open = await pages();
			return all.filter((r) => !open.has(r.page));
		},
		keep(deck, w) {
			if (!w) {
				dropText(stores, mine + deck);
				return true;
			}
			const kept = keepText(stores, mine + deck, `${VERSION} ${now()} ${w.from} ${w.sum}\n${toText(w.update)}`);
			if (!kept) full?.(deck);
			return kept;
		},
		expire(r) {
			if (now() - r.at > KEEP_MS) drop(r.key);
		},
		clear(deck, saved) {
			early.drop(deck);
			const done = new Set(saved.map((r) => r.raw));
			for (const k of [mine + deck, ...found(deck).flatMap(([k, raw]) => (done.has(raw) || !parse(k, raw) ? k : []))]) drop(k);
		},
		pages: () => new Set(found().flatMap(([k]) => nameOf(k)?.[1] ?? [])),
		decks: (of) => [...new Set(found().flatMap(([k]) => (of === undefined || nameOf(k)?.[1] === of ? (nameOf(k)?.[2] ?? []) : [])))],
		async taken(r) {
			if (isOld(r)) return void (get(r.key) === r.raw && drop(r.key));
			if ((await pages()).has(r.page)) return void closedAt.delete(r.page);
			if (settled(r.page) && get(r.key) === r.raw) drop(r.key);
		},
	};
}
