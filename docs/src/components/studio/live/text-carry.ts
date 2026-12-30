// The shared text's latest changes, so an edit made on an older text reaches the newest one BY POSITION. Searching for the
// words around it (text-rebase.ts) can find the wrong place, or none.

import { followHeld } from '@/lib/compose/held-slide';
import { buildDeckIndex, type DeckIndex, updateDeckIndex } from '@/lib/deck-outline';
import { unsliced } from '@/lib/filo/patch';
import type { FocusHub } from '@/lib/fuoco/hub';
import type { Outline } from '@/lib/fuoco/outline';

/** One replacement: `insert` in place of the characters from `from` to `to`. */
export type Span = { from: number; to: number; insert: string };
/** A Yjs text delta: the exact change from one shared text to the next. */
export type Delta = readonly { retain?: number; insert?: unknown; delete?: number }[];

/** What a writer knows of its own change: `slide`, put in or taken out, or moved to there, and `moved`, the new number of each
 *  slide it had (-1: gone), as a slide op gives it (deck-ops.ts `DeckOpResult`). */
export type Known = { slide: number; moved?: readonly number[] };

/** Steps a view keeps: about an hour of steady typing beside an open menu. */
const MAX_STEPS = 20_000;

const isLowHalf = (s: string, i: number) => (s.charCodeAt(i) & 0xfc00) === 0xdc00;

/** Changes the Studio's slide index takes in one by one for one draw. More arrive only while a tab is hidden. */
const MAX_TEXTS = 500;

/** One letter or word typed: it takes nothing out and starts no line, comment or code block. A run of these goes in as one, since
 *  the place of each is known, and taking the slide index through every letter would cost more the further a draw is behind. */
const isTyping = ([s, ...more]: readonly Span[]) => !!s && !more.length && s.from === s.to && !/[\n`~<>-]/.test(s.insert);

/** `texts` without those where an open ``` or <!-- swallows slides that both `from` and `to` show: those would lose their ids. */
function unswallowed(from: string, texts: string[], to: string): string[] {
	let deck: DeckIndex | undefined;
	const swallowed = (text: string) => {
		deck = updateDeckIndex(deck, text);
		return text.split('\n---\n').length - deck.units.length;
	};
	const [first, ...rest] = texts.length ? [from, ...texts, to].map(swallowed) : [];
	const most = Math.max(first, rest[rest.length - 1]);
	return texts.filter((_, i) => rest[i] <= most);
}

/** How many characters `a` and `b` share at the start, up to `max`. */
export function sharedStart(a: string, b: string, max: number): number {
	let n = 0;
	while (n < max && a.charCodeAt(n) === b.charCodeAt(n)) n++;
	return n;
}
/** The same at the end. */
export function sharedEnd(a: string, b: string, max: number): number {
	let n = 0;
	while (n < max && a.charCodeAt(a.length - 1 - n) === b.charCodeAt(b.length - 1 - n)) n++;
	return n;
}
/** `size` characters were put into or taken out of `long` at `p`. The same change can be read further left (`x\n|y\n|` is also
 *  `|x\ny|\n`): where it then starts with a slide separator, else at a line start, or `p` when it cannot. A slide put in or
 *  taken out so leaves the letters of the next one alone, also when both begin alike: a caret in that slide stays in it. */
function lineStart(long: string, p: number, size: number): number {
	for (let q = p; ; q--) {
		if (long.startsWith('\n\n---\n', q)) return q;
		if (q === 0 || long[q - 1] !== long[q - 1 + size]) break;
	}
	let start = p;
	while (start > 0 && long[start - 1] !== '\n' && long[start - 1] === long[start - 1 + size]) start--;
	return start === 0 || long[start - 1] === '\n' ? start : p;
}

/** `p`, or the start of slide `slide` of `long` when the same change can be read from there too: of two slides that read the
 *  same, the text alone can't say which one is new or gone, and the writer can. */
function slideStart(long: string, p: number, size: number, slide: number): number {
	const at = buildDeckIndex(long).units[slide]?.start ?? p;
	return at < p && long.slice(at, p) === long.slice(at + size, p + size) ? at : p;
}

/**
 * The one span where `a` and `b` differ, or null when they are equal. Whole lines put in or taken out are read as starting
 * at a line start, and whole slides at their separator, where the author put them. A character stored as two halves (an emoji) is never cut.
 * `slide`: the slide put in, as its number in `b`, or the one taken out, as its number in `a`.
 */
export function editOf(a: string, b: string, slide = -1): Span | null {
	if (a === b) return null;
	const min = Math.min(a.length, b.length);
	let p = sharedStart(a, b, min);
	let s = sharedEnd(a, b, min - p);
	if (p + s === min) {
		// Nothing was replaced, only put in or taken out.
		const [long, size] = [a.length > b.length ? a : b, Math.abs(a.length - b.length)];
		const start = lineStart(long, slide < 0 ? p : slideStart(long, p, size, slide), size);
		// A slide put in goes past the line break it starts with: what someone else types at the end of the slide above at that
		// moment is then in another place, and stays there.
		const past = long === b && long.startsWith('\n\n---\n', start) && long[start + size] === '\n' ? 1 : 0;
		s += p - start - past;
		p = start + past;
	}
	if (p > 0 && (isLowHalf(a, p) || isLowHalf(b, p))) p--;
	if (s > 0 && (isLowHalf(a, a.length - s) || isLowHalf(b, b.length - s))) s--;
	return { from: p, to: a.length - s, insert: unsliced(b.slice(p, b.length - s)) }; // the shared text keeps it all session
}

/** `text` without its slide `i`, for a move. */
function without(text: string, { units }: Outline, i: number): string | null {
	if (!units[i]) return null;
	const { from, start, end } = units[i];
	if (i + 1 < units.length) return text.slice(0, start) + text.slice(units[i + 1].start);
	// The last one goes with the separator above it.
	return text.slice(0, from).replace(/\n*---\s*$/, '') + text.slice(start + text.slice(start, end).trimEnd().length);
}

/** A delta as single insertions and deletions, each placed in the text the ones before it left. */
function stepsOf(delta: Delta): Span[] {
	const steps: Span[] = [];
	let at = 0;
	for (const op of delta) {
		if (op.retain) at += op.retain;
		else if (typeof op.insert === 'string') {
			steps.push({ from: at, to: at, insert: op.insert });
			at += op.insert.length;
		} else if (op.delete) steps.push({ from: at, to: at + op.delete, insert: '' });
	}
	return steps;
}

/**
 * Edit `e` and step `s` were both made on one text. Each as it reads once the other is in, or null when they clash: someone
 * else's words are inside what `e` removes, or the place `e` writes at is gone.
 */
function pass(e: Span, s: Span): { edit: Span; step: Span } | null {
	const grown = e.insert.length - (e.to - e.from);
	const moved = (x: Span, by: number): Span => ({ from: x.from + by, to: x.to + by, insert: x.insert });
	if (s.insert) {
		// At one place, theirs goes first, except before whole lines of mine: those belong to the line above them.
		const mineFirst = e.from === e.to && e.insert.endsWith('\n') && !e.insert.startsWith('\n');
		if (s.from < e.from || (s.from === e.from && !mineFirst)) return { edit: moved(e, s.insert.length), step: s };
		return s.from < e.to ? null : { edit: e, step: moved(s, grown) };
	}
	if (s.to <= e.from) return { edit: moved(e, s.from - s.to), step: s };
	if (s.from >= e.to) return { edit: e, step: moved(s, grown) };
	// They overlap. Two removals join; anything I write in place of words they removed has lost its place.
	if (e.insert) return null;
	const from = Math.min(e.from, s.from);
	const left = Math.max(0, e.from - s.from);
	const right = Math.max(0, s.to - e.to);
	const mine = Math.max(0, s.from - e.from) + Math.max(0, e.to - s.to);
	return { edit: { from, to: from + mine, insert: '' }, step: { from, to: from + left + right, insert: '' } };
}

/**
 * What one writer works from: the text it shows, and the steps from that text to the newest shared one. The screen, Compose,
 * the Terms list and an open slide menu each have their own, and can each be behind by a different amount.
 */
export class View {
	private constructor(
		readonly text: string,
		private steps: Span[] | null,
	) {}

	static of(text: string, steps: readonly Span[] = []): View {
		return new View(text, [...steps]);
	}

	copy(): View {
		return new View(this.text, this.steps && [...this.steps]);
	}

	/** A shared change. Past `MAX_STEPS` the view is given up, and its next write is refused. */
	add(steps: readonly Span[]): void {
		if (!this.steps) return;
		if (this.steps.length + steps.length > MAX_STEPS) this.steps = null;
		else this.steps.push(...steps);
	}

	/** `next`, made on this view's text, as an edit of the newest text, and the view its writer then has. Null: they clash.
	 *  `strict`, for blocks of text rather than typing: so does a write beside words someone removed, or over only some of them.
	 *  `slide`: as in `editOf`. */
	place(next: string, strict = false, slide?: number): { edit: Span | null; after: View } | null {
		if (!this.steps) return null;
		const mine = editOf(this.text, next, slide);
		if (!mine) return { edit: null, after: this };
		let edit = mine;
		const rest: Span[] = [];
		for (const s of this.steps) {
			const both = pass(edit, s);
			if (!both) return null;
			edit = both.edit;
			rest.push(both.step);
		}
		if (strict && !this.edgesStay(mine)) {
			const left = edit.to - edit.from;
			if (mine.insert || (left > 0 && left < mine.to - mine.from)) return null;
		}
		return { edit, after: new View(next, rest) };
	}

	/** `place`, for a writer that knows which slide it put in, took out or moved: a move is those two, one after the other. */
	placeKnown(next: string, strict: boolean, known?: Known): { edits: Span[]; after: View } | null {
		const deck = known?.moved && buildDeckIndex(this.text);
		// An op on a slide of a `split: headings` deck can cut slides first: its numbers are then of another text.
		const moved = known?.moved?.length === deck?.units.length ? known?.moved : undefined;
		const gone = moved?.indexOf(-1) ?? -1;
		const slide = gone < 0 ? known?.slide : gone;
		const from = moved && known && gone < 0 ? moved.indexOf(known.slide) : -1;
		const between = deck && from >= 0 && from !== known?.slide ? without(this.text, deck, from) : null;
		const out = between === null ? { edit: null, after: this as View } : this.place(between, strict, from);
		const put = out?.after.place(next, strict, slide);
		return out && put ? { edits: [out.edit, put.edit].filter((e) => e !== null), after: put.after } : null;
	}

	/** Whether the characters on both sides of `e` are still in the newest text. */
	private edgesStay(e: Span): boolean {
		return (e.from === 0 || this.find(e.from - 1, e.from) !== null) && (e.to === this.text.length || this.find(e.to, e.to + 1) !== null);
	}

	/** Where the characters from `from` to `to` are in the newest text, or null when they are all gone. Words put in at `from` go before them. */
	find(from: number, to: number): number | null {
		if (!this.steps) return null;
		let a = from;
		let b = to;
		for (const s of this.steps) {
			const n = s.insert.length;
			if (n) {
				if (s.from <= a) a += n;
				if (s.from < b) b += n;
			} else {
				a -= Math.max(0, Math.min(a, s.to) - s.from);
				b -= Math.max(0, Math.min(b, s.to) - s.from);
				if (a >= b) return null;
			}
		}
		return a;
	}
}

/**
 * The shared text's changes since the oldest text that can still be on screen, and what each writer shows meanwhile. A writer
 * that keeps its own words (Compose, the Terms list) shows what it wrote until the Studio draws a text that holds it.
 */
export class TextCarry {
	private log: { text: string; steps: Span[] }[] = [];
	/** Changes so far. */
	private count = 0;
	/** By writer: what it shows, and the change that has to be drawn before it shows the Studio's text again. */
	private views = new Map<string, { view: View; until: number }>();

	/** The shared text on screen. */
	screen: string;
	/** The one on screen before it: a pane can take one more draw to follow (the Terms list builds its rows after it). */
	private before: string;

	constructor(public newest: string) {
		this.screen = newest;
		this.before = newest;
	}

	/** The first co-editor's change since the Source editor last wrote, counted as `count`; 0 for none. */
	private theirs = 0;
	/** How many changes the text on screen has. */
	private shown = 0;

	/**
	 * The screen has a co-editor's change that the Source editor has not proved it has. A text from nowhere may then lack
	 * that change, and written over the shared text it would delete it (#4759).
	 */
	get unseen(): boolean {
		return this.theirs > 0 && this.shown >= this.theirs;
	}

	/** The shared text changed to `text`. `by` the Source editor: it held the whole shared text as it wrote. */
	changed(delta: Delta, text: string, by: 'editor' | 'studio' | 'theirs' = 'theirs'): void {
		const steps = stepsOf(delta);
		this.log.push({ text: this.newest, steps });
		this.count++;
		if (by === 'editor') this.theirs = 0;
		else if (by === 'theirs') this.theirs ||= this.count;
		for (const { view } of this.views.values()) view.add(steps);
		this.newest = text;
	}

	/**
	 * The Studio has drawn `text`. The one it drew before is kept too: a pane can take a draw to follow. A text that came
	 * back (a letter typed, then deleted) counts as its FIRST time: the texts in between can still have a render to come
	 * (#4614).
	 */
	drawn(text: string): void {
		const at = this.first(text);
		if (at < 0) return;
		if (text !== this.screen) {
			this.before = this.screen;
			this.screen = text;
		}
		const done = this.count - this.log.length + at;
		this.shown = done;
		this.log.splice(0, Math.min(at, Math.max(0, this.first(this.before))));
		for (const [who, v] of this.views) if (v.until <= done) this.views.delete(who);
	}

	private first(text: string): number {
		const at = this.log.findIndex((x) => x.text === text);
		return at < 0 && text === this.newest ? this.log.length : at;
	}

	/** What `text`'s writer works from: a shared text that can still be on screen, or a writer's own. Undefined for any other. */
	viewOf(text: string): View | undefined {
		if (text === this.newest) return View.of(text);
		const at = this.log.findLastIndex((x) => x.text === text);
		if (at >= 0) return View.of(text, this.log.slice(at).flatMap((x) => x.steps));
		for (const { view } of this.views.values()) if (view.text === text) return view;
	}

	/** Of `texts`, the one the session had last. A text can come back (a letter typed, then deleted), so that it was shared once
	 *  does not say this change of an editor got out. Undefined when it had none of them. */
	latest(...texts: string[]): string | undefined {
		const at = (t: string) => (t === this.newest ? this.log.length : this.log.findLastIndex((x) => x.text === t));
		const last = texts.reduce((a, b) => (at(b) > at(a) ? b : a));
		return at(last) < 0 ? texts.find((t) => this.viewOf(t)) : last;
	}

	/** How many changes the slides a menu is open on were taken through (`catchUp`), or -1 when the last text was not a shared one. */
	private caught = 0;

	/** The shared texts after `from` up to `to`, oldest first, without those inside a run of typing, each with how many changes made it (-1: not a shared one). After
	 *  the last `from`: a slide deleted and put back keeps its id. */
	between(from: string, to: string): { text: string; at: number }[] {
		const textAt = (i: number) => this.log[i]?.text ?? this.newest;
		const first = this.count - this.log.length;
		// Back from the newest: the log holds up to an hour of changes, and a draw is a few behind.
		let last = this.log.length;
		while (last >= 0 && textAt(last) !== from) last--;
		let end = last < 0 ? 0 : last;
		while (end <= this.log.length && textAt(end) !== to) end++;
		if (end > this.log.length) return [{ text: to, at: -1 }];
		const all = last < 0 ? [] : this.log.slice(last + 1, end).flatMap(({ text, steps }, i) => (isTyping(steps) && isTyping(this.log[last + i].steps) ? [] : [{ text, at: first + last + 1 + i }]));
		const kept = new Set(all.length > MAX_TEXTS ? [] : unswallowed(from, all.map((x) => x.text), to));
		return [...all.filter((x) => kept.has(x.text)), { text: to, at: first + end }];
	}

	/** The slides a menu is open on, taken on to `deck`, the text after `at` changes. */
	private lead(deck: Outline | null, at: number): void {
		const first = this.count - this.log.length;
		const known = at >= 0 && this.caught >= first && at >= this.caught;
		const was = this.caught === this.count ? this.newest : this.log[this.caught - first]?.text;
		followHeld(deck, known ? { was, steps: this.log.slice(this.caught - first, at - first).flatMap((x) => x.steps), many: at - this.caught > 1 } : null);
		this.caught = at;
	}

	/** Gives the slide index, and the slides a menu is open on, each shared text up to `to`, so a slide is followed through
	 *  every change: over several at once, two slides that read the same can be taken for each other (#4735). */
	catchUp(hub: FocusHub, to: string): void {
		const from = hub.outline()?.source ?? '';
		// The index can already hold an edit this browser made itself, which the slides were not taken through yet.
		const first = this.count - this.log.length;
		let own = Math.max(0, this.caught - first + 1);
		while (own < this.log.length && this.log[own].text !== from) own++;
		if (own < this.log.length) this.lead(hub.outline(), first + own);
		for (const { text, at } of this.between(from, to)) {
			hub.update(text, { by: 'shell', duringRender: true });
			this.lead(hub.outline(), at);
		}
	}

	/** `who` shows `view` until its write, the newest change, is drawn. */
	wrote(who: string, view: View): void {
		this.views.set(who, { view: view.copy(), until: this.count });
	}

	/** Something opened on `text` acts on it later, however much is drawn meanwhile. */
	pin(who: string, text: string): void {
		const view = this.viewOf(text);
		if (view) this.views.set(who, { view: view.copy(), until: Number.POSITIVE_INFINITY });
	}

	unpin(who: string): void {
		this.views.delete(who);
	}
}
