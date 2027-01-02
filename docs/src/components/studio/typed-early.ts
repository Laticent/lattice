// What a page types before the deck's Yjs doc is open here (#4617). The engine takes seconds to load on a slow phone, and the
// page can close before it has. So an edit is kept as small text steps on a named state of the deck, in localStorage, in the
// save's own turn. Any page can put the steps into the doc later, any number of times: the letters get their ids from the
// record, not from the page that puts them in (deck-doc `playSteps`). In the Studio's first load, so no Yjs here.

import { newPageId, type Step, stepsOf } from '@/lib/vault/text-steps';

/** One page's steps, in order, under the Yjs client id its letters get. Steps are only ever added at the end. */
export type Run = { by: number; steps: Step[] };
/** What the first step is typed on: a doc state (the stamp's `head`), or its text while no state is known. `view`: from that
 *  state's text to the one on the screen, when the screen was behind the doc. */
export type State = { head: string; view?: Step[] };
export type On = State | { text: string };
/** By this id: not steps but an older version's whole text, on a text of which it names only the hash. */
export const OLD = 0;
/** `runs` can start with another page's: the ones in the startup copy this page typed on. `from`: that text's hash. */
export type Early = { on: On; runs: Run[]; from: string };

/** `<prefix><page>-<deck id>`. */
export const EARLY_PREFIX = 'feybon-studio-early-';

/** The texts `sumOf` was last asked for. One keystroke asks for the same two or three, and a hash of 400 KB takes 1 ms. */
const lastSums: [text: string, sum: string][] = [];
/** A text's length and FNV-1a hash over UTF-16 units: enough to tell whether two texts of one deck are the same. */
export function sumOf(text: string): string {
	const known = lastSums.find(([t]) => t === text);
	if (known) return known[1];
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	const sum = `${text.length}:${(h >>> 0).toString(36)}`;
	lastSums.unshift([text, sum]);
	lastSums.length = Math.min(lastSums.length, 4);
	return sum;
}
export const newPageName = () => `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

export type Stores = {
	local: Pick<Storage, 'setItem' | 'removeItem'>;
	/** This tab's own, for when `local` is full: its next load reads it. */
	session?: Pick<Storage, 'setItem' | 'removeItem'>;
	/** A cache in `local` that may go to make room. */
	spare?: string;
	/** None had room for what is typed in `deck`. */
	full?: (deck: string) => void;
};
export function keepText({ local, session, spare }: Stores, key: string, value: string): boolean {
	const tries = [() => local.setItem(key, value), () => (spare && local.removeItem(spare), local.setItem(key, value)), () => session?.setItem(key, value)];
	for (const [i, set] of tries.entries()) {
		try {
			set();
			if (i < 2) session?.removeItem(key); // an older one, from when there was no room
			return i < 2 || !!session;
		} catch {
			/* no room, or no such storage */
		}
	}
	return false;
}
export function dropText({ local, session }: Stores, key: string): void {
	for (const s of [local, session]) {
		try {
			s?.removeItem(key);
		} catch {
			/* no such storage */
		}
	}
}

/** One page's edits that no doc has yet, per deck, and where the text it shows comes from. */
export function earlyTyped(page: string, stores: Stores) {
	const typed = new Map<string, { list: Early[]; text: string }>();
	const copies = new Map<string, { base: string; text: string }>();
	/** The text last learned, and the one an editor that does not listen yet still shows. */
	const known = new Map<string, { text: string; early: Early }[]>();
	const knownOf = (deck: string, text: string | undefined): Early | undefined => known.get(deck)?.find((k) => k.text === text)?.early;
	const learn = (deck: string, text: string, early: Early, shown?: string) => void known.set(deck, [{ text, early }, ...(known.get(deck) ?? []).filter((k) => k.text === shown && k.text !== text)]);
	const write = (name: string, deck: string, list: Early[], sum: string) => keepText(stores, `${EARLY_PREFIX}${name}-${deck}`, JSON.stringify({ v: 1, at: Date.now(), sum, list })) || stores.full?.(deck);
	const drop = (deck: string) => {
		typed.delete(deck);
		dropText(stores, `${EARLY_PREFIX}${page}-${deck}`);
	};
	return {
		/** In the keys of what this page keeps, and in the Web Lock that says it is open. */
		page,
		/** `early` says how to make `text`, the deck's now. `shown`: what the editor still shows; how to make that stays known, for
		 *  it is what is typed on next. */
		know: learn,
		/** How to make `text`, for the startup copy; undefined while that is not known. */
		originOf(deck: string, text: string): Early | undefined {
			const t = typed.get(deck);
			if (t?.text === text && t.list.length === 1) return t.list[0];
			return knownOf(deck, text);
		},
		/** How to make `text`, when it was shown before its last lines were saved: another page's steps are in it. `waits`: another
		 *  page keeps something for the deck, so its letters can be in the state itself. */
		borrowed(deck: string, text: string | undefined, waits = false): Early | undefined {
			const k = knownOf(deck, text);
			return waits || k?.runs.length ? k : undefined;
		},
		/** `deck` starts here with `text` in it, new or after it was deleted elsewhere: that is its first version, and what is
		 *  typed next stands on it. */
		made(deck: string, text: string): Early | undefined {
			if (typed.has(deck)) return undefined;
			const early: Early = { on: { text }, runs: [{ by: newPageId(), steps: [] }], from: sumOf('') };
			typed.set(deck, { list: [early], text });
			write(page, deck, [early], sumOf(text));
			return early;
		},
		/** An edit of `deck` from `base` to `next` that no doc takes yet: keep it. Every edit of one run gives the same object
		 *  back, which holds them all. `isNew`: the vault has no such deck. With no `base` either, nobody has a text of it yet (a built-in one has the text it ships with). */
		note(deck: string, base: string, next: string, isNew = false): Early | undefined {
			if (isNew && !base && next) return this.made(deck, next);
			let t = typed.get(deck);
			if (base === next && t?.text !== base) return undefined;
			if (!t || t.text !== base) {
				const from = knownOf(deck, base) ?? { on: { text: base }, runs: [] };
				const run = { by: newPageId(), steps: [] };
				t = { list: [...(t?.list ?? []), { on: from.on, runs: [...from.runs.map((r) => ({ by: r.by, steps: [...r.steps] })), run], from: sumOf(base) }], text: base };
				typed.set(deck, t);
			}
			const early = t.list[t.list.length - 1];
			if (next !== base) early.runs[early.runs.length - 1].steps.push(...stepsOf(base, next));
			t.text = next;
			write(page, deck, t.list, sumOf(next));
			return early;
		},
		/** The doc has these, and the page's record of it holds them: they need no steps. `asSteps`: put in as steps, so they
		 *  still say how the text they end on is made, for the next edit and the startup copy. */
		took(deck: string, took: Set<Early>, asSteps: (e: Early) => boolean): void {
			const t = typed.get(deck);
			if (!t) return;
			const last = t.list[t.list.length - 1];
			if (took.has(last) && 'head' in last.on && asSteps(last)) learn(deck, t.text, last);
			t.list = t.list.filter((e) => !took.has(e));
			if (t.list.length) write(page, deck, t.list, sumOf(t.text));
			else drop(deck);
		},
		/** Forget what was typed here for `deck`: it was deleted. */
		drop,
		/** An older version's startup copy: `text`, perhaps not saved, typed on a text that hashes to `base`. Kept as a closed
		 *  page's steps before this version writes over the copy. */
		keepOld(deck: string, base: string, text: string): void {
			const sum = sumOf(text);
			if (sum !== base) write(`old${sum.replace(':', 'x')}`, deck, [{ on: { text: base }, runs: [{ by: OLD, steps: [[0, 0, text]] }], from: base }], sum);
		},
		/** The startup copy of `deck` this page began on: `text`, on the saved text that hashes to `base`. This tab's own comes first. */
		copy: (deck: string, base: string, text: string) => void (copies.has(deck) || copies.set(deck, { base, text })),
		copyOf: (deck: string) => copies.get(deck),
		/** A record of `deck` cannot be read: what it held is in the startup copy, which goes in as an older version's does. True when
		 *  there is a record of that to take in now. */
		rescue(deck: string): boolean {
			const c = copies.get(deck);
			if (!c?.text) return false;
			copies.set(deck, { ...c, text: '' }); // once
			this.keepOld(deck, c.base, c.text);
			return true;
		},
	};
}
export type EarlyTyped = ReturnType<typeof earlyTyped>;
