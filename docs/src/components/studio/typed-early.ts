// What a page types before the deck's Yjs doc is open here (#4617). The engine takes seconds to load on a slow phone, and the
// page can close before it has. So an edit is kept as small text steps on a named state of the deck, in localStorage, in the
// save's own turn. Any page can put the steps into the doc later, any number of times: the letters get their ids from the
// record, not from the page that puts them in (deck-doc `playSteps`). In the Studio's first load, so no Yjs here.

/** At `at`, `out` letters go and `add` comes in: whole lines, so an emoji is never cut in half. */
export type Step = [at: number, out: number, add: string];
/** One page's steps, in order, under the Yjs client id its letters get. Steps are only ever added at the end. */
export type Run = { by: number; steps: Step[] };
/** What the first step is typed on: a doc state (the stamp's `head`), or its text while no state is known. `view`: from that
 *  state's text to the one on the screen, when the screen was behind the doc. `sum`: an older
 *  version's startup copy, which names only its text's hash. */
export type State = { head: string; view?: Step };
export type On = State | { text: string } | { sum: string };
/** `runs` can start with another page's: the ones in the startup copy this page typed on. `from`: that text's hash. */
export type Early = { on: On; runs: Run[]; from: string };

/** `<prefix><page>-<deck id>`. */
export const EARLY_PREFIX = 'feybon-studio-early-';

/** A text's length and FNV-1a hash over UTF-16 units: enough to tell whether two texts of one deck are the same. */
export function sumOf(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
	return `${text.length}:${(h >>> 0).toString(36)}`;
}
export function stepOf(from: string, to: string): Step {
	const n = Math.min(from.length, to.length);
	let a = 0;
	while (a < n && from[a] === to[a]) a++;
	a = a ? from.lastIndexOf('\n', a - 1) + 1 : 0;
	let b = 0;
	while (b < n - a && from[from.length - 1 - b] === to[to.length - 1 - b]) b++;
	const line = from.indexOf('\n', from.length - b);
	b = b && line >= 0 ? from.length - line - 1 : 0;
	return [a, from.length - b - a, to.slice(a, to.length - b)];
}
export const stepped = (text: string, [at, out, add]: Step): string => text.slice(0, at) + add + text.slice(at + out);

/** `theirs` and `mine` were both typed on `base`: one text with every line of both. Where they changed the same lines, theirs
 *  stand and the lines typed in `mine` follow them. */
export function bothTyped(base: string, theirs: string, mine: string): string {
	const [at, out, add] = stepOf(base, theirs);
	const [a, o, typed] = stepOf(base, mine);
	const end = at + add.length;
	if (a >= at + out) return stepped(theirs, [a - out + add.length, o, typed]);
	if (a + o <= at) return stepped(theirs, [a, o, typed]);
	const had = base.slice(a, a + o).split('\n');
	const lines = typed.split('\n').filter((l) => {
		const i = had.indexOf(l);
		if (i >= 0) had.splice(i, 1);
		return i < 0;
	});
	const added = lines.join('\n').trimEnd();
	if (!added.trim()) return theirs;
	const before = theirs.slice(0, end);
	return `${before}${before && !before.endsWith('\n') ? '\n' : ''}${added}\n${theirs.slice(end)}`;
}

/** Who wrote the letters of one run: an id as deck-doc `pageClient` makes them. */
const newLetters = () => 2 ** 32 + Math.floor(Math.random() * (2 ** 53 - 2 ** 32));
export const newPageName = () => `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

export type Stores = {
	local: Pick<Storage, 'setItem' | 'removeItem'>;
	/** This tab's own, for when `local` is full: its next load reads it. */
	session?: Pick<Storage, 'setItem' | 'removeItem'>;
	/** A cache in `local` that may go to make room. */
	spare?: string;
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
	/** The text last learned, and the one an editor that does not listen yet still shows. */
	const known = new Map<string, { text: string; early: Early }[]>();
	const knownOf = (deck: string, text: string | undefined): Early | undefined => known.get(deck)?.find((k) => k.text === text)?.early;
	const learn = (deck: string, text: string, early: Early, shown?: string) => void known.set(deck, [{ text, early }, ...(known.get(deck) ?? []).filter((k) => k.text === shown && k.text !== text)]);
	const write = (name: string, deck: string, list: Early[], sum: string) => keepText(stores, `${EARLY_PREFIX}${name}-${deck}`, JSON.stringify({ v: 1, at: Date.now(), sum, list }));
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
			const early: Early = { on: { text }, runs: [{ by: newLetters(), steps: [] }], from: sumOf('') };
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
				const run = { by: newLetters(), steps: [] };
				t = { list: [...(t?.list ?? []), { on: from.on, runs: [...from.runs.map((r) => ({ by: r.by, steps: [...r.steps] })), run], from: sumOf(base) }], text: base };
				typed.set(deck, t);
			}
			const early = t.list[t.list.length - 1];
			if (next !== base) early.runs[early.runs.length - 1].steps.push(stepOf(base, next));
			t.text = next;
			write(page, deck, t.list, sumOf(next));
			return early;
		},
		/** Stand the last run of `early`, this page's own, on `on` in place of what it names, with new letters: in its record first, so nobody
		 *  plays both. False when there was no room, and nothing changed. */
		restand(deck: string, early: Early, on: State): boolean {
			const t = typed.get(deck);
			if (!t?.list.includes(early)) return false;
			const next: Early = { ...early, on, runs: [{ ...early.runs[early.runs.length - 1], by: newLetters() }] };
			const kept = write(page, deck, t.list.map((e) => (e === early ? next : e)), sumOf(t.text));
			if (kept) Object.assign(early, next);
			return kept;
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
			if (sum !== base) write(`old${sum.replace(':', 'x')}`, deck, [{ on: { sum: base }, runs: [{ by: 0, steps: [[0, -1, text]] }], from: base }], sum);
		},
	};
}
export type EarlyTyped = ReturnType<typeof earlyTyped>;
